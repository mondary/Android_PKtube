package expo.modules.pkweb

import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import android.util.Log
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.TextureView
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.updatePadding
import androidx.media3.common.C
import androidx.media3.common.AudioAttributes
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import expo.modules.pkweb.mediatracks.MediaTracks
import java.util.Locale
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sqrt

/** Full-screen player for the streams the browser detects; the page that hosted them is the referer. */
object PKVideoPlayer {
  private const val LOWEST_BITRATE = 0
  private const val SEEK_STEP_MS = 10_000L
  private const val PLAYER_MEDIA_CHANNEL = "pk-player-media"
  private const val PLAYER_MEDIA_TAG = "pk-player-media"
  private const val PLAYER_MEDIA_ID = 424244
  // Fixed buttons; the drag follows the finger to the nearest 0.01×.
  private val RATES = listOf(1f, 1.25f, 1.5f, 1.75f, 2f)
  // The corner player keeps the size and the room of the app's other mini players.
  private const val MINI_MARGIN_DP = 12f
  private const val MINI_WIDTH_RATIO = 0.58f
  private const val MINI_MAX_WIDTH_DP = 260f
  private const val MINI_RADIUS_DP = 8f
  // The swipe gestures follow the YouTube player's (lib/gesture-zones.ts), so
  // the same settings feel the same on both players.
  // At 1x, crossing the whole volume or brightness range takes a quarter of
  // the player height; the user's multiplier scales that distance.
  private const val GESTURE_TRAVEL_PER_RANGE = 0.25f
  // Touches this close to a screen edge belong to Android, not to the player.
  private const val GESTURE_EDGE_X_DP = 32f
  private const val GESTURE_EDGE_Y_DP = 24f
  // A drag becomes a gesture once it has gone this far without heading sideways.
  private const val GESTURE_VERTICAL_DOMINANCE = 1.2f
  // The speed drag, as in the YouTube player (lib/player-gestures.ts): a
  // sideways move becomes a speed change past this distance, then the speed
  // follows the finger, 48 dp for 0.1×.
  private const val SPEED_DRAG_START_DP = 24f
  private const val SPEED_DRAG_RANGE_DP = 480f

  // The window brightness is linear, the system slider is not: half way on the
  // slider is about 0.07 for the window (Android's BrightnessUtils curve). The
  // gestures work on the slider's scale, as the YouTube gestures do
  // (content/gestures-v9.ts), so the same percentage lights the same way on
  // both players.
  private fun gammaToLinear(percent: Int): Float {
    val g = percent.coerceIn(0, 100) / 100.0
    val n = if (g <= 0.5) (g / 0.5) * (g / 0.5) else exp((g - 0.55991073) / 0.17883277) + 0.28466892
    return (n / 12).coerceIn(0.01, 1.0).toFloat()
  }

  private fun linearToGamma(value: Float): Int {
    val n = value.coerceIn(0f, 1f) * 12
    val g = if (n <= 1) 0.5 * sqrt(n) else 0.17883277 * ln(n - 0.28466892) + 0.55991073
    return (g.coerceIn(0.0, 1.0) * 100).roundToInt()
  }

  /** What the player tells the app while it plays, and where it stopped. */
  class Listener(
    val closed: (started: Boolean, zoom: Int, index: Int, positionMs: Long, durationMs: Long) -> Unit,
    val progress: (index: Int, positionMs: Long, durationMs: Long) -> Unit = { _, _, _ -> },
    val miniPosition: (x: Float, y: Float) -> Unit = { _, _ -> },
    val download: (source: PKVideoSource, pageTitle: String) -> Unit = { _, _ -> },
  )

  // The overlay lives in the activity's own window, which is what Android pins:
  // a Dialog would keep playing sound with no window left to show.
  private class ActiveSession(
    val activity: Activity,
    val enter: () -> Unit,
    val mode: (Boolean) -> Unit,
    val close: () -> Unit,
    val pause: () -> Unit,
    val minimized: () -> Boolean,
  )

  @Volatile private var activeSession: ActiveSession? = null
  // One hint for the corner player is enough for the life of the process.
  private var miniHintShown = false

  fun isActive(): Boolean = activeSession != null

  /** True while the player covers the screen: it then owns the back key. Shrunk
   * into the corner, Back goes back to the page underneath. */
  fun handlesBack(): Boolean = activeSession?.let { !it.minimized() } ?: false

  /** Closes the player from the activity's back key, before React Native sees it. */
  fun closeActive() {
    activeSession?.close()
  }

  /** Another engine started: this player gives up the sound. */
  fun pauseActive() {
    activeSession?.pause()
  }

  /** Returns true when this player handled the departure (it is the top layer). */
  fun onUserLeaveHint(activity: Activity): Boolean {
    val session = activeSession ?: return false
    if (session.activity !== activity) return false
    session.enter()
    return true
  }

  fun onModeChanged(activity: Activity, inPictureInPicture: Boolean) {
    val session = activeSession ?: return
    if (session.activity !== activity) return
    session.mode(inPictureInPicture)
  }

  fun onActivityStopped(activity: Activity) {
    val session = activeSession ?: return
    if (session.activity !== activity) return
    // The pinned window was dismissed (the X or a swipe down): no window is
    // left to show the stream, so stop it instead of playing on unseen.
    if (activity.isInPictureInPictureMode) session.close()
  }

  private fun rateLabel(rate: Float, french: Boolean): String {
    val number = if (rate == rate.toInt().toFloat()) rate.toInt().toString() else rate.toString()
    return (if (french) number.replace('.', ',') else number) + "×"
  }

  // The engine's own user agent is not a browser's: many sites answer it with a 403.
  private const val MOBILE_UA =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

  private data class StreamPosition(val index: Int, val positionMs: Long, val playWhenReady: Boolean)

  fun show(
    activity: Activity,
    sources: List<PKVideoSource>,
    initialIndex: Int,
    initialZoom: Int,
    bufferMinutes: Int,
    cacheMb: Int,
    prefetchMinutes: Int,
    options: PKPlayOptions,
    listener: Listener,
  ) {
    require(initialIndex in sources.indices)
    require(sources.all { it.url.startsWith("https://") || it.url.startsWith("http://") })
    var failed = false
    val french = Locale.getDefault().language == "fr"
    val gestureScale = options.gestureSensitivity.coerceIn(0.25, 4.0).toFloat()
    // The player is a view in the activity's own window, not a Dialog: Android
    // can only pin the activity, and a Dialog would leave the sound playing
    // with no window to show it when the user goes home.
    val window = activity.window
    val content = activity.findViewById<ViewGroup>(android.R.id.content)
    val originalBrightness = window.attributes.screenBrightness
    var closePlayer: () -> Unit = {}
    var enterPip: () -> Unit = {}
    // Shrinks the player into a corner of the app, or brings it back full screen.
    var shrink: (Boolean) -> Unit = { _ -> }
    val trackSelector = DefaultTrackSelector(activity)
    // Watching at 1.5× empties the forward buffer half again as fast: keep the
    // configured minutes ready (was the 50 s default) so a speed bump or a slow
    // server does not stall the picture.
    val aheadMs = bufferMinutes.coerceIn(1, 30) * 60_000
    val loadControl = DefaultLoadControl.Builder()
      .setBufferDurationsMs(
        /* minBufferMs = */ aheadMs,
        /* maxBufferMs = */ aheadMs,
        /* bufferForPlaybackMs = */ 2_500,
        /* bufferForPlaybackAfterRebufferMs = */ 5_000,
      )
      .setBackBuffer((aheadMs / 2).coerceAtLeast(30_000), true)
      .setPrioritizeTimeOverSizeThresholds(true)
      .build()
    val player = ExoPlayer.Builder(activity)
      .setTrackSelector(trackSelector)
      .setLoadControl(loadControl)
      // The controller's rewind/forward buttons: exactly -5 s and +15 s.
      .setSeekBackIncrementMs(5_000L)
      .setSeekForwardIncrementMs(15_000L)
      // Taking the audio focus is what a car expects: a navigation prompt or a
      // call lowers or pauses the stream, and losing the headset or the car's
      // Bluetooth stops it instead of playing on with no sound.
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(C.USAGE_MEDIA)
          .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
          .build(),
        true,
      )
      .setHandleAudioBecomingNoisy(true)
      .build()
    var zoom = initialZoom.coerceIn(0, 100)
    // A texture view can be scaled continuously; a surface view cannot. The
    // player view clips its content frame by default, so both levels open up.
    val view = LayoutInflater.from(activity).inflate(R.layout.pk_video_view, null) as PKPlayerView
    view.player = player
    // PlayerView feeds text and bitmap cues to its own SubtitleView, a sibling
    // of the zoomed texture, independent of controller visibility.
    val subtitles = view.subtitleView
    val languages = MediaTracks(player)
    var languageDialog: AlertDialog? = null
    view.setBackgroundColor(Color.BLACK)
    view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
    // The timeline keeps the played part indigo, the buffer cyan and the rest
    // translucent, so the three zones cannot be confused.
    view.findViewById<androidx.media3.ui.DefaultTimeBar>(androidx.media3.ui.R.id.exo_progress)?.apply {
      setPlayedColor(0xFF818CF8.toInt())
      setBufferedColor(0xFF22D3EE.toInt())
      setUnplayedColor(0x40FFFFFF)
      setScrubberColor(Color.WHITE)
    }
    view.clipChildren = false
    (view.getChildAt(0) as? ViewGroup)?.clipChildren = false

    // The same media carousel as the YouTube view: a session and a MediaStyle
    // card, so the stream can be paused or resumed from the system player.
    var currentIndex = initialIndex
    val notificationManager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      notificationManager.getNotificationChannel(PLAYER_MEDIA_CHANNEL) == null
    ) {
      notificationManager.createNotificationChannel(
        NotificationChannel(PLAYER_MEDIA_CHANNEL, "PK Vidéocaster", NotificationManager.IMPORTANCE_LOW),
      )
    }
    var playerSession: MediaSessionCompat? = MediaSessionCompat(activity, "PKVideoPlayer").also { session ->
      session.setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          player.play()
        }

        override fun onPause() {
          player.pause()
        }

        override fun onStop() {
          closePlayer()
        }
      })
      session.isActive = true
    }
    fun updatePlayerNotification() {
      val session = playerSession ?: return
      val playing = player.isPlaying
      val detail = sources.getOrNull(currentIndex)?.label?.ifBlank { null } ?: "PK Vidéocaster"
      session.setMetadata(
        MediaMetadataCompat.Builder()
          .putString(MediaMetadataCompat.METADATA_KEY_TITLE, "PK Vidéocaster")
          .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, detail)
          .build(),
      )
      session.setPlaybackState(
        PlaybackStateCompat.Builder()
          .setActions(
            PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_STOP,
          )
          .setState(
            if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
            PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN,
            1f,
          )
          .build(),
      )
      val notification = NotificationCompat.Builder(activity, PLAYER_MEDIA_CHANNEL)
        .setSmallIcon(android.R.drawable.ic_media_play)
        .setContentTitle("PK Vidéocaster")
        .setContentText(detail)
        .setOngoing(playing)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setStyle(MediaStyle().setMediaSession(session.sessionToken))
        .build()
      notificationManager.notify(PLAYER_MEDIA_TAG, PLAYER_MEDIA_ID, notification)
    }

    val root = FrameLayout(activity).apply {
      setBackgroundColor(Color.BLACK)
      addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    }

    val density = activity.resources.displayMetrics.density
    fun Int.dp() = (this * density).roundToInt()
    // Where the corner player was last dropped, as fractions of the room it can move in.
    var miniX = options.miniX.toFloat().coerceIn(0f, 1f)
    var miniY = options.miniY.toFloat().coerceIn(0f, 1f)
    var minimized = false
    // True while the system picture in picture shows the stream: the corner
    // layout is set aside for the duration.
    var miniSuspended = false
    var miniDragged = false
    // The picture's shape, taken when the player shrinks so the box does not
    // change size under the finger afterwards.
    var miniRatio = 16f / 9f

    // 0% keeps the whole picture (letterboxed), 100% crops it to cover the
    // screen: the same continuous framing as the YouTube player's own bar.
    fun applyZoom() {
      val surface = view.videoSurfaceView as? TextureView ?: return
      val video = player.videoSize
      val width = view.width.toFloat()
      val height = view.height.toFloat()
      if (video.width <= 0 || video.height <= 0 || width <= 0f || height <= 0f) {
        surface.scaleX = 1f
        surface.scaleY = 1f
        return
      }
      val fit = min(width / video.width, height / video.height)
      val cover = max(width / video.width, height / video.height)
      val maxScale = if (fit > 0f) cover / fit else 1f
      val scale = 1f + (maxScale - 1f) * (zoom / 100f)
      surface.scaleX = scale
      surface.scaleY = scale
    }
    view.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> applyZoom() }

    // Gesture readout: the icon, the value and a vertical level, as in the
    // player the user asked to match.
    val hudIcon = TextView(activity).apply { setTextColor(Color.WHITE); textSize = 24f }
    val hudValue = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 24f
      typeface = Typeface.DEFAULT_BOLD
      setPadding(18.dp(), 0, 18.dp(), 0)
    }
    val barWidth = 6.dp()
    val barHeight = 110.dp()
    val barFill = View(activity).apply { setBackgroundColor(Color.WHITE) }
    val bar = FrameLayout(activity).apply {
      addView(View(activity).apply { setBackgroundColor(0x59FFFFFF) }, FrameLayout.LayoutParams(barWidth, FrameLayout.LayoutParams.MATCH_PARENT))
      addView(barFill, FrameLayout.LayoutParams(barWidth, 0, Gravity.BOTTOM))
    }
    val hud = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      setPadding(26.dp(), 18.dp(), 26.dp(), 18.dp())
      background = GradientDrawable().apply {
        cornerRadius = 18 * density
        setColor(0xCC000000.toInt())
      }
      visibility = View.GONE
      addView(hudIcon)
      addView(hudValue)
      addView(bar, LinearLayout.LayoutParams(barWidth, barHeight).apply { leftMargin = 20.dp() })
    }
    root.addView(hud, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    // The second readout, as in the YouTube player: a transparent column on
    // the side of the finger, with the icon, the value and a tall white rail.
    val hudStyle = options.gestureHud
    val sideIcon = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 19f
      gravity = Gravity.CENTER
      setShadowLayer(4f, 0f, 1f, Color.BLACK)
    }
    val sideValue = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 13f
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      setShadowLayer(4f, 0f, 1f, Color.BLACK)
    }
    val sideBarWidth = 6.dp()
    val sideFill = View(activity).apply { setBackgroundColor(Color.WHITE) }
    val sideRail = FrameLayout(activity).apply {
      addView(View(activity).apply { setBackgroundColor(0x59FFFFFF) }, FrameLayout.LayoutParams(sideBarWidth, FrameLayout.LayoutParams.MATCH_PARENT))
      addView(sideFill, FrameLayout.LayoutParams(sideBarWidth, 0, Gravity.BOTTOM))
    }
    val sideHud = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      visibility = View.GONE
      addView(sideIcon, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(sideValue, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(sideRail, LinearLayout.LayoutParams(sideBarWidth, 0, 1f).apply { topMargin = 10.dp() })
    }
    val sideParams = FrameLayout.LayoutParams(44.dp(), 0, Gravity.CENTER_VERTICAL or Gravity.LEFT).apply {
      leftMargin = 38.dp()
    }
    root.addView(sideHud, sideParams)
    root.addOnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
      if (bottom - top != oldBottom - oldTop) {
        sideParams.height = ((bottom - top) * 0.76f).roundToInt()
        sideHud.layoutParams = sideParams
      }
    }
    // The third readout, as in the YouTube player: a dark pill right under the
    // toolbar, with the icon, a horizontal white rail and the value.
    val topIcon = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 20f
      gravity = Gravity.CENTER_VERTICAL
    }
    val topValue = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 15f
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER_VERTICAL
      minWidth = 40.dp()
    }
    val topRailWidth = 150.dp()
    val topRailHeight = 6.dp()
    val topFill = View(activity).apply { setBackgroundColor(Color.WHITE) }
    val topRail = FrameLayout(activity).apply {
      background = GradientDrawable().apply {
        cornerRadius = 3 * density
        setColor(0x59FFFFFF.toInt())
      }
      clipToOutline = true
      addView(topFill, FrameLayout.LayoutParams(0, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.START))
    }
    val topHud = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(18.dp(), 12.dp(), 18.dp(), 12.dp())
      background = GradientDrawable().apply {
        cornerRadius = 18 * density
        setColor(0xCC000000.toInt())
      }
      visibility = View.GONE
      addView(topIcon, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(topRail, LinearLayout.LayoutParams(topRailWidth, topRailHeight).apply {
        leftMargin = 12.dp()
        rightMargin = 12.dp()
      })
      addView(topValue, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    root.addView(
      topHud,
      FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply {
        topMargin = 58.dp()
      },
    )
    val seekHud = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 20f
      typeface = Typeface.DEFAULT_BOLD
      setPadding(26.dp(), 14.dp(), 26.dp(), 14.dp())
      background = GradientDrawable().apply {
        cornerRadius = 18 * density
        setColor(0xCC000000.toInt())
      }
      visibility = View.GONE
    }
    root.addView(seekHud, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    val hideSeek = Runnable { seekHud.visibility = View.GONE }
    fun showSeek(deltaMs: Long) {
      val seconds = abs(deltaMs) / 1000
      seekHud.text = if (deltaMs < 0) "⏪ $seconds s" else "⏩ $seconds s"
      seekHud.visibility = View.VISIBLE
      seekHud.removeCallbacks(hideSeek)
      seekHud.postDelayed(hideSeek, 800)
    }
    // The hold-to-2× badge stays up for as long as the finger is down, so it
    // sits in the top-right corner instead of over the middle of the film.
    val speedBadge = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 14f
      typeface = Typeface.DEFAULT_BOLD
      setPadding(14.dp(), 7.dp(), 14.dp(), 7.dp())
      background = GradientDrawable().apply {
        cornerRadius = 14 * density
        setColor(0x99000000.toInt())
      }
      visibility = View.GONE
    }
    root.addView(
      speedBadge,
      FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply {
        topMargin = 18.dp()
        marginEnd = 18.dp()
      },
    )
    fun hideGestureHud() {
      hud.visibility = View.GONE
      sideHud.visibility = View.GONE
      topHud.visibility = View.GONE
    }
    val hideHud = Runnable { hideGestureHud() }
    fun placeSideHud(left: Boolean) {
      val params = sideHud.layoutParams as FrameLayout.LayoutParams
      params.gravity = Gravity.CENTER_VERTICAL or (if (left) Gravity.LEFT else Gravity.RIGHT)
      params.leftMargin = if (left) 38.dp() else 0
      params.rightMargin = if (left) 0 else 38.dp()
      sideHud.layoutParams = params
    }
    fun paintSideFill(level: Int) {
      val available = sideRail.height
      if (available <= 0) return
      sideFill.layoutParams = FrameLayout.LayoutParams(sideBarWidth, (available * level / 100f).toInt(), Gravity.BOTTOM)
    }
    // The readout of any gesture: an icon, a value and the level on the gauge.
    fun showReadout(icon: String, value: String, level: Int, left: Boolean) {
      val shown = if (icon.isEmpty()) View.GONE else View.VISIBLE
      when (hudStyle) {
        "sides" -> {
          sideIcon.text = icon
          sideIcon.visibility = shown
          sideValue.text = value
          placeSideHud(left)
          if (sideRail.height > 0) paintSideFill(level) else sideRail.post { paintSideFill(level) }
          sideHud.visibility = View.VISIBLE
        }
        "top" -> {
          topIcon.text = icon
          topIcon.visibility = shown
          topValue.text = value
          topFill.layoutParams =
            FrameLayout.LayoutParams((topRailWidth * level / 100f).toInt(), FrameLayout.LayoutParams.MATCH_PARENT, Gravity.START)
          topHud.visibility = View.VISIBLE
        }
        else -> {
          hudIcon.text = icon
          hudIcon.visibility = shown
          hudValue.text = value
          barFill.layoutParams = FrameLayout.LayoutParams(barWidth, (barHeight * level / 100f).toInt(), Gravity.BOTTOM)
          hud.visibility = View.VISIBLE
        }
      }
      root.removeCallbacks(hideHud)
      root.postDelayed(hideHud, 1_200)
    }
    fun showGesture(icon: String, percent: Int, left: Boolean) {
      val level = percent.coerceIn(0, 100)
      // The square shows the bare number, as the YouTube player's square does.
      showReadout(icon, if (hudStyle == "center") level.toString() else "$level%", level, left)
    }

    val handler = Handler(Looper.getMainLooper())
    var currentStarted = false
    var previousStream: StreamPosition? = null
    var wantedHeight: Int? = null
    var speed = 1f
    var speedBeforeHold: Float? = null
    var locked = false
    lateinit var startTimeout: Runnable

    // Background full download of the current progressive stream into the disk
    // cache: once the configured minutes have been watched, the rest of the
    // file lands on disk ahead of the playback, so the network stops mattering.
    val prefetchCancelled = AtomicBoolean(false)
    val activeWriter = java.util.concurrent.atomic.AtomicReference<CacheWriter?>(null)
    var prefetchThread: Thread? = null
    var prefetchKey = ""
    var closed = false

    fun isProgressive(): Boolean =
      sources.getOrNull(currentIndex)?.url?.substringBefore('?')?.lowercase()?.let {
        !it.endsWith(".m3u8") && !it.endsWith(".mpd")
      } ?: false

    fun cancelPrefetch() {
      prefetchCancelled.set(true)
      activeWriter.getAndSet(null)?.cancel()
      prefetchThread?.interrupt()
      prefetchThread = null
      prefetchKey = ""
    }

    fun startPrefetch(cache: androidx.media3.datasource.cache.SimpleCache, url: String) {
      prefetchCancelled.set(false)
      prefetchKey = url
      prefetchThread = Thread({
        try {
          val source = sources[currentIndex]
          val upstream = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(
              buildMap {
                if (source.referer.startsWith("http://") || source.referer.startsWith("https://")) {
                  put("Referer", source.referer)
                }
                put("User-Agent", source.userAgent.ifBlank { MOBILE_UA })
                if (source.cookies.isNotBlank()) put("Cookie", source.cookies)
              },
            )
          val dataSource = CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstream)
            .createDataSource() as CacheDataSource
          val spec = DataSpec.Builder()
            .setUri(android.net.Uri.parse(url))
            .setLength(C.LENGTH_UNSET.toLong())
            .build()
          val writer = CacheWriter(dataSource, spec, ByteArray(512 * 1024), null)
          activeWriter.set(writer)
          try {
            while (!prefetchCancelled.get() && !Thread.currentThread().isInterrupted) {
              try {
                // Skips the stretches already on disk, then keeps downloading;
                // the player reads what is complete and falls back to its own
                // connection for the span being written, so nothing stalls.
                writer.cache()
                break // the whole stream is on disk
              } catch (error: IOException) {
                if (prefetchCancelled.get()) break
                // Network hiccup: pick up again from where it stopped.
                Thread.sleep(2_000)
              }
            }
          } finally {
            activeWriter.compareAndSet(writer, null)
          }
        } catch (_: Exception) {
          // A closed player or an interrupted read simply ends the prefetch.
        }
      }, "pk-prefetch").apply { start() }
    }

    val prefetchCheck = object : Runnable {
      override fun run() {
        if (closed) return
        if (!prefetchCancelled.get()) {
          val cache = if (cacheMb > 0) StreamCache.get(activity, cacheMb) else null
          val url = sources.getOrNull(currentIndex)?.url
          if (cache != null && prefetchMinutes > 0 && !failed && url != null && isProgressive() &&
            player.duration > 0 && player.currentPosition >= prefetchMinutes * 60_000L &&
            prefetchThread == null && prefetchKey != url
          ) {
            startPrefetch(cache, url)
          }
        }
        handler.postDelayed(this, 5_000)
      }
    }
    handler.postDelayed(prefetchCheck, 5_000)

    // The app keeps where the stream is, so the film can be resumed even when
    // the player is never closed properly.
    var reportedAt = -1L
    fun durationMs(): Long = player.duration.takeIf { it > 0 } ?: 0L
    fun positionMs(): Long = max(0L, player.currentPosition)
    val progressTick = object : Runnable {
      override fun run() {
        if (closed) return
        if (currentStarted) {
          val position = positionMs()
          if (reportedAt < 0 || abs(position - reportedAt) >= 5_000) {
            reportedAt = position
            listener.progress(currentIndex, position, durationMs())
          }
        }
        handler.postDelayed(this, 5_000)
      }
    }
    handler.postDelayed(progressTick, 5_000)

    fun loadStream(index: Int, positionMs: Long = C.TIME_UNSET, playWhenReady: Boolean = true) {
      val source = sources[index]
      languageDialog?.dismiss()
      subtitles?.setCues(null)
      if (currentIndex != index) {
        // Overrides identify groups in the old manifest. Keep quality and the
        // user's explicit subtitle Off preference, not the old group bindings.
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
          .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
          .clearOverridesOfType(C.TRACK_TYPE_TEXT)
          .build()
      }
      currentIndex = index
      currentStarted = false
      reportedAt = -1L
      if (prefetchKey != source.url) cancelPrefetch()
      // A fresh stream starts with prefetching available again.
      prefetchCancelled.set(false)
      // What the page's own player would send: its frame as the referer, its
      // origin, its browser user agent and its cookies.
      val headers = buildMap {
        if (source.referer.startsWith("http://") || source.referer.startsWith("https://")) {
          put("Referer", source.referer)
          val uri = runCatching { java.net.URI(source.referer) }.getOrNull()
          uri?.rawAuthority?.let { put("Origin", "${uri.scheme}://$it") }
        }
        put("User-Agent", source.userAgent.ifBlank { MOBILE_UA })
        if (source.cookies.isNotBlank()) put("Cookie", source.cookies)
      }
      val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setDefaultRequestProperties(headers)
      // With the disk cache on, downloads land in it and stay readable across
      // players; a span being written by someone else is read from the network
      // instead of waiting, so playback never stalls behind the prefetch.
      val diskCache = StreamCache.get(activity, cacheMb)
      val dataSource: androidx.media3.datasource.DataSource.Factory = if (diskCache != null) {
        CacheDataSource.Factory().setCache(diskCache).setUpstreamDataSourceFactory(http)
      } else {
        http
      }
      val media = DefaultMediaSourceFactory(activity).setDataSourceFactory(dataSource).createMediaSource(MediaItem.fromUri(source.url))
      player.setMediaSource(media, positionMs)
      player.playWhenReady = playWhenReady
      handler.removeCallbacks(startTimeout)
      handler.postDelayed(startTimeout, 25_000)
      player.prepare()
    }

    fun markStarted() {
      if (currentStarted) return
      currentStarted = true
      previousStream = null
      handler.removeCallbacks(startTimeout)
    }

    fun failStream(reason: String) {
      val previous = previousStream
      previousStream = null
      if (previous != null) {
        val message = if (french) "Flux indisponible. Reprise du flux précédent." else "Stream unavailable. Resuming the previous stream."
        Toast.makeText(activity, message, Toast.LENGTH_LONG).show()
        loadStream(previous.index, previous.positionMs, previous.playWhenReady)
      } else {
        failed = true
        Toast.makeText(activity, reason, Toast.LENGTH_LONG).show()
        closePlayer()
      }
    }

    // An earlier stream is what a failed switch comes back to.
    fun switchTo(index: Int) {
      if (index == currentIndex) return
      if (currentStarted) {
        val position = if (player.playbackState == Player.STATE_ENDED) 0L else player.currentPosition
        previousStream = StreamPosition(currentIndex, position, player.playWhenReady)
      }
      loadStream(index)
    }

    fun videoFormats(): List<Format> = player.currentTracks.groups
      .filter { it.type == C.TRACK_TYPE_VIDEO }
      .flatMap { group ->
        (0 until group.length).mapNotNull { index ->
          if (group.isTrackSupported(index)) group.getTrackFormat(index) else null
        }
      }
    fun heights() = videoFormats().map { it.height }.filter { it > 0 }.distinct().sorted()

    // Éco / Data saver asks the engine for the lowest bitrate the stream offers.
    val economy = if (french) "Éco" else "Eco"
    fun qualityLabel(height: Int?) = when (height) {
      null -> "Auto"
      LOWEST_BITRATE -> economy
      else -> "${height}p"
    }

    fun applyQuality() {
      val parameters = trackSelector.buildUponParameters()
        .clearVideoSizeConstraints()
        .setForceHighestSupportedBitrate(false)
        .setForceLowestBitrate(wantedHeight == LOWEST_BITRATE)
      val cap = if (wantedHeight == LOWEST_BITRATE) heights().firstOrNull() else wantedHeight
      cap?.let { parameters.setMaxVideoSize(Int.MAX_VALUE, it) }
      trackSelector.setParameters(parameters)
    }

    // The settings live in one pill across the top, as in the YouTube player's
    // own toolbar: every option is a button, and the active one is lit.
    val pill = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(4.dp(), 4.dp(), 4.dp(), 4.dp())
      background = GradientDrawable().apply {
        cornerRadius = 50 * density
        setColor(0xBF0F0F11.toInt())
        setStroke(1.dp(), 0x26FFFFFF)
      }
    }
    val scroller = HorizontalScrollView(activity).apply {
      isHorizontalScrollBarEnabled = false
      overScrollMode = View.OVER_SCROLL_NEVER
      // A short pill sits in the middle of the row; a long one scrolls.
      isFillViewport = true
      val row = FrameLayout(activity)
      row.addView(pill, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
      // Wrap content, not the viewport's width: the row has to be as wide as
      // the options it holds, or everything past the edge is unreachable.
      addView(row, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT))
    }
    // Assigned once rebuild exists: a button redraws the row it sits in.
    var rebuild: () -> Unit = {}
    fun chip(label: String, selected: Boolean, redraw: Boolean = true, description: String? = null, select: () -> Unit) {
      val look = { color: Int -> GradientDrawable().apply { cornerRadius = 30 * density; setColor(color) } }
      val button = Button(activity).apply {
        text = label
        contentDescription = description
        isAllCaps = false
        typeface = Typeface.DEFAULT_BOLD
        textSize = 12f
        includeFontPadding = false
        setTextColor(
          ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_selected), intArrayOf()),
            intArrayOf(0xFF161616.toInt(), 0xFFDDDDDD.toInt()),
          ),
        )
        minWidth = 0
        minimumWidth = 0
        minHeight = 0
        minimumHeight = 0
        setPadding(8.dp(), 0, 8.dp(), 0)
        isSelected = selected
        background = StateListDrawable().apply {
          addState(intArrayOf(android.R.attr.state_pressed), look(0x33FFFFFF))
          addState(intArrayOf(android.R.attr.state_selected), look(0xFFF5F5F5.toInt()))
          addState(intArrayOf(), look(Color.TRANSPARENT))
        }
        setOnClickListener {
          select()
          if (redraw) rebuild()
        }
      }
      pill.addView(button, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, 34.dp()).apply { setMargins(1.dp(), 0, 1.dp(), 0) })
    }
    fun caption(text: String) {
      pill.addView(
        TextView(activity).apply {
          this.text = text
          setTextColor(0xFFA1A1AA.toInt())
          typeface = Typeface.DEFAULT_BOLD
          textSize = 11f
          setPadding(6.dp(), 0, 2.dp(), 0)
        },
        LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT),
      )
    }
    fun divider() {
      pill.addView(
        View(activity).apply { setBackgroundColor(0xFF52525B.toInt()) },
        LinearLayout.LayoutParams(1.dp(), 22.dp()).apply { setMargins(5.dp(), 0, 5.dp(), 0) },
      )
    }

    fun languageChip(text: Boolean) {
      val menu = languages.menu(text)
      val tracks = menu.getJSONArray("tracks")
      if (tracks.length() == 0) return
      val title = if (!text) "Audio" else if (french) "Sous-titres" else "Subtitles"
      val off = if (french) "Désactivés" else "Off"
      val current = if (menu.has("currentId")) menu.getString("currentId") else null
      val offset = if (text) 1 else 0
      var checked = if (text && current == "") 0 else -1
      for (index in 0 until tracks.length()) {
        if (tracks.getJSONObject(index).getString("id") == current) {
          checked = index + offset
          break
        }
      }
      fun label(row: Int) = if (row < offset) off else tracks.getJSONObject(row - offset).getString("name")
      val description = if (checked < 0) title else "$title · ${label(checked)}"
      val compact = activity.resources.configuration.screenWidthDp < 550
      val button = if (!compact) description else if (text) "CC" else "Audio"
      chip(button, compact && text && checked > 0, redraw = false, description = description) {
        val labels = Array(tracks.length() + offset) { label(it) }
        languageDialog = AlertDialog.Builder(activity)
          .setTitle(title)
          .setSingleChoiceItems(labels, checked) { dialog, row ->
            val id = if (row < offset) "" else tracks.getJSONObject(row - offset).getString("id")
            dialog.dismiss()
            languages.select(text, id)
          }
          .setOnDismissListener { languageDialog = null }
          .show()
      }
    }

    rebuild = {
      // Keep the row where the user scrolled it: rebuilding jumps back to the start.
      val scrolled = scroller.scrollX
      pill.removeAllViews()
      if (options.speedMode == "all") {
        for (rate in RATES) {
          chip(rateLabel(rate, french), rate == speed) {
            speed = rate
            player.setPlaybackSpeed(rate)
          }
        }
      } else {
        chip(rateLabel(speed, french), true) {
          // Each press goes to the next step above the current speed, back to the first one past 2×.
          speed = RATES.firstOrNull { it > speed } ?: RATES.first()
          player.setPlaybackSpeed(speed)
        }
      }
      languageChip(text = false)
      languageChip(text = true)
      if (options.showQuality) {
      divider()
      val formats = videoFormats()
      val severalRenditions = formats.distinctBy { it.height to it.bitrate }.size > 1
      val renditions = listOf<Int?>(null) +
        (if (severalRenditions || wantedHeight == LOWEST_BITRATE) listOf(LOWEST_BITRATE) else emptyList()) +
        heights()
      for (rendition in renditions) {
        chip(qualityLabel(rendition), rendition == wantedHeight) {
          wantedHeight = rendition
          applyQuality()
        }
      }
      }
      if (options.showZoom) {
      divider()
      caption(if (french) "Zoom" else "Zoom")
      val zoomValue = TextView(activity).apply {
        text = "$zoom %"
        setTextColor(0xFFDDDDDD.toInt())
        typeface = Typeface.DEFAULT_BOLD
        textSize = 11f
        minWidth = 34.dp()
        gravity = Gravity.END or Gravity.CENTER_VERTICAL
        includeFontPadding = false
      }
      val zoomBar = SeekBar(activity).apply {
        max = 100
        progress = zoom
        contentDescription = if (french) "Zoom de l’image" else "Picture zoom"
        progressTintList = ColorStateList.valueOf(0xFF818CF8.toInt())
        progressBackgroundTintList = ColorStateList.valueOf(0x40FFFFFF)
        thumbTintList = ColorStateList.valueOf(Color.WHITE)
        setOnTouchListener { _, _ ->
          // The pill scrolls horizontally; the slider needs those moves.
          scroller.requestDisallowInterceptTouchEvent(true)
          false
        }
        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
          override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
            if (!fromUser) return
            zoom = value
            zoomValue.text = "$value %"
            applyZoom()
          }
          override fun onStartTrackingTouch(bar: SeekBar) = Unit
          override fun onStopTrackingTouch(bar: SeekBar) = Unit
        })
      }
      pill.addView(zoomBar, LinearLayout.LayoutParams(112.dp(), 34.dp()))
      pill.addView(zoomValue, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, 34.dp()).apply { setMargins(4.dp(), 0, 6.dp(), 0) })
      }
      if (sources.size > 1) {
        divider()
        caption(if (french) "Flux" else "Stream")
        for (index in sources.indices) {
          val source = sources[index]
          chip(source.label.ifBlank { (index + 1).toString() }, index == currentIndex) { switchTo(index) }
        }
      }
      scroller.post { scroller.scrollTo(scrolled, 0) }
    }

    fun iconButton(icon: Int, description: String, size: Int = 40): ImageButton = ImageButton(activity).apply {
      setImageResource(icon)
      contentDescription = description
      imageTintList = ColorStateList.valueOf(Color.WHITE)
      scaleType = ImageView.ScaleType.CENTER_INSIDE
      minimumWidth = 0
      minimumHeight = 0
      val pad = ((size - 20) / 2).dp()
      setPadding(pad, pad, pad, pad)
      background = GradientDrawable().apply {
        cornerRadius = size / 2f * density
        setColor(0xBF0F0F11.toInt())
        setStroke(1.dp(), 0x26FFFFFF)
      }
    }
    val lockTitle = if (french) "Verrouiller les commandes" else "Lock controls"
    val unlockTitle = if (french) "Déverrouiller les commandes" else "Unlock controls"
    val closeTitle = if (french) "Fermer le lecteur" else "Close player"
    val miniTitle = if (french) "Réduire en mini-lecteur dans l’application" else "Shrink to the in-app mini player"
    val pipTitle = if (french) "Image dans l’image système, au-dessus des autres applications" else "System picture in picture, over the other apps"
    val downloadTitle = if (french) "Télécharger la vidéo" else "Download video"
    val expandTitle = if (french) "Agrandir le lecteur" else "Expand the player"
    val playTitle = if (french) "Lire" else "Play"
    val pauseTitle = if (french) "Mettre en pause" else "Pause"
    val close = iconButton(R.drawable.pk_ic_close, closeTitle).apply {
      setOnClickListener { closePlayer() }
    }
    // Two different picture-in-pictures: the corner player stays inside the
    // app and lets the page be browsed, the system one follows the user to the
    // home screen and over the other apps.
    val mini = iconButton(R.drawable.pk_ic_pip_mini, miniTitle).apply {
      setOnClickListener { shrink(true) }
    }
    val pip = iconButton(R.drawable.pk_ic_pip_system, pipTitle).apply {
      setOnClickListener { enterPip() }
    }
    val download = iconButton(R.drawable.pk_ic_download, downloadTitle).apply {
      setOnClickListener { sources.getOrNull(currentIndex)?.let { listener.download(it, options.pageTitle) } }
    }
    val lock = iconButton(R.drawable.pk_ic_lock_open, lockTitle)
    val topBar = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(8.dp(), 6.dp(), 8.dp(), 0)
      addView(close, LinearLayout.LayoutParams(40.dp(), 40.dp()))
      addView(scroller, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(6.dp(), 0, 6.dp(), 0) })
      addView(download, LinearLayout.LayoutParams(40.dp(), 40.dp()).apply { setMargins(0, 0, 6.dp(), 0) })
      addView(mini, LinearLayout.LayoutParams(40.dp(), 40.dp()).apply { setMargins(0, 0, 6.dp(), 0) })
      addView(pip, LinearLayout.LayoutParams(40.dp(), 40.dp()).apply { setMargins(0, 0, 6.dp(), 0) })
      addView(lock, LinearLayout.LayoutParams(40.dp(), 40.dp()))
    }
    lock.setOnClickListener {
      locked = !locked
      lock.setImageResource(if (locked) R.drawable.pk_ic_lock else R.drawable.pk_ic_lock_open)
      lock.contentDescription = if (locked) unlockTitle else lockTitle
      view.useController = !locked && !minimized
      // Locked, only the lock stays under the same finger.
      close.visibility = if (locked) View.GONE else View.VISIBLE
      mini.visibility = if (locked) View.GONE else View.VISIBLE
      pip.visibility = if (locked) View.GONE else View.VISIBLE
      download.visibility = if (locked) View.GONE else View.VISIBLE
      scroller.visibility = if (locked) View.GONE else View.VISIBLE
      topBar.animate().cancel()
      topBar.visibility = View.VISIBLE
      topBar.alpha = 1f
    }
    root.addView(topBar, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
    // The pill comes and goes with the player's own controls.
    view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { visibility ->
      if (!locked && !minimized) {
        topBar.animate().cancel()
        if (visibility == View.VISIBLE) {
          topBar.visibility = View.VISIBLE
          topBar.alpha = 1f
        } else {
          topBar.animate().alpha(0f).setDuration(180).withEndAction {
            if (!locked && !minimized && !view.isControllerFullyVisible) topBar.visibility = View.GONE
          }.start()
        }
      }
    })

    // ── The corner player ───────────────────────────────────────────────────
    // The same picture keeps playing in a small box over the page, so the
    // site can be browsed without stopping the film.
    fun miniMargin(): Float = MINI_MARGIN_DP * density
    fun miniRoomX(boxWidth: Int): Float = (content.width - boxWidth).toFloat() - 2 * miniMargin()
    fun miniRoomY(boxHeight: Int): Float = (content.height - boxHeight).toFloat() - 2 * miniMargin()
    fun miniBox(): Pair<Int, Int> {
      val roomWidth = content.width.takeIf { it > 0 } ?: activity.resources.displayMetrics.widthPixels
      val roomHeight = content.height.takeIf { it > 0 } ?: activity.resources.displayMetrics.heightPixels
      var width = min(roomWidth * MINI_WIDTH_RATIO, MINI_MAX_WIDTH_DP * density)
      var height = width / miniRatio
      val maxHeight = roomHeight * 0.5f
      if (height > maxHeight) {
        height = maxHeight
        width = height * miniRatio
      }
      return width.roundToInt() to height.roundToInt()
    }
    fun placeMini() {
      val (width, height) = miniBox()
      root.translationX = miniMargin() + miniRoomX(width).coerceAtLeast(0f) * miniX
      root.translationY = miniMargin() + miniRoomY(height).coerceAtLeast(0f) * miniY
    }
    fun persistMiniPosition() {
      val (width, height) = miniBox()
      val roomX = miniRoomX(width)
      val roomY = miniRoomY(height)
      miniX = if (roomX > 0) ((root.translationX - miniMargin()) / roomX).coerceIn(0f, 1f) else 1f
      miniY = if (roomY > 0) ((root.translationY - miniMargin()) / roomY).coerceIn(0f, 1f) else 1f
      listener.miniPosition(miniX, miniY)
    }
    fun applyLayout() {
      val params = root.layoutParams as? FrameLayout.LayoutParams ?: return
      if (minimized && !miniSuspended) {
        val (width, height) = miniBox()
        params.width = width
        params.height = height
        params.gravity = Gravity.TOP or Gravity.START
        root.layoutParams = params
        root.elevation = 8 * density
        root.clipToOutline = true
        placeMini()
      } else {
        params.width = ViewGroup.LayoutParams.MATCH_PARENT
        params.height = ViewGroup.LayoutParams.MATCH_PARENT
        params.gravity = Gravity.CENTER
        root.layoutParams = params
        root.elevation = 0f
        root.clipToOutline = false
        root.translationX = 0f
        root.translationY = 0f
      }
    }
    root.outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, MINI_RADIUS_DP * density)
      }
    }
    // A rotation or a resize puts the corner player back inside the window.
    root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
      if (minimized && !miniSuspended && !miniDragged) placeMini()
    }

    val miniPlay = iconButton(R.drawable.pk_ic_pause, pauseTitle, 34)
    val miniExpand = iconButton(R.drawable.pk_ic_expand, expandTitle, 34)
    val miniClose = iconButton(R.drawable.pk_ic_close, closeTitle, 34)
    val miniBar = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(5.dp(), 5.dp(), 5.dp(), 5.dp())
      visibility = View.GONE
      addView(miniPlay, LinearLayout.LayoutParams(34.dp(), 34.dp()))
      addView(View(activity), LinearLayout.LayoutParams(0, 0, 1f))
      addView(miniExpand, LinearLayout.LayoutParams(34.dp(), 34.dp()).apply { setMargins(5.dp(), 0, 5.dp(), 0) })
      addView(miniClose, LinearLayout.LayoutParams(34.dp(), 34.dp()))
    }
    // Above the picture, so a drag never reaches the player's own gestures.
    val miniTouch = View(activity).apply {
      visibility = View.GONE
      isClickable = true
    }
    root.addView(miniTouch, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    root.addView(miniBar, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
    val hideMiniBarJob = Runnable { miniBar.visibility = View.GONE }
    fun showMiniBar() {
      // The icon says what a press will do: pause a playing stream, play a paused one.
      val playing = player.isPlaying
      miniPlay.setImageResource(if (playing) R.drawable.pk_ic_pause else R.drawable.pk_ic_play)
      miniPlay.contentDescription = if (playing) pauseTitle else playTitle
      miniBar.visibility = View.VISIBLE
      miniBar.removeCallbacks(hideMiniBarJob)
      miniBar.postDelayed(hideMiniBarJob, 3_500)
    }
    fun hideMiniBar() {
      miniBar.removeCallbacks(hideMiniBarJob)
      miniBar.visibility = View.GONE
    }
    miniPlay.setOnClickListener {
      val resumes = !player.isPlaying
      if (resumes) player.play() else player.pause()
      miniPlay.setImageResource(if (resumes) R.drawable.pk_ic_pause else R.drawable.pk_ic_play)
      miniPlay.contentDescription = if (resumes) pauseTitle else playTitle
      showMiniBar()
    }
    miniExpand.setOnClickListener { shrink(false) }
    miniClose.setOnClickListener { closePlayer() }
    val touchSlop = ViewConfiguration.get(activity).scaledTouchSlop
    var pressX = 0f
    var pressY = 0f
    var originX = 0f
    var originY = 0f
    miniTouch.setOnTouchListener { _, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          pressX = event.rawX
          pressY = event.rawY
          originX = root.translationX
          originY = root.translationY
          miniDragged = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - pressX
          val dy = event.rawY - pressY
          if (!miniDragged && Math.hypot(dx.toDouble(), dy.toDouble()).toFloat() > touchSlop) {
            miniDragged = true
            hideMiniBar()
          }
          if (miniDragged) {
            val (width, height) = miniBox()
            root.translationX = (originX + dx).coerceIn(miniMargin(), miniMargin() + miniRoomX(width).coerceAtLeast(0f))
            root.translationY = (originY + dy).coerceIn(miniMargin(), miniMargin() + miniRoomY(height).coerceAtLeast(0f))
          }
          true
        }
        MotionEvent.ACTION_UP -> {
          if (miniDragged) {
            miniDragged = false
            persistMiniPosition()
          } else if (minimized) {
            // A tap unfolds the three buttons; a second tap folds them back.
            if (miniBar.visibility == View.VISIBLE) hideMiniBar() else showMiniBar()
          }
          true
        }
        MotionEvent.ACTION_CANCEL -> {
          miniDragged = false
          true
        }
        else -> false
      }
    }
    rebuild()

    // The swipe gestures are the YouTube player's (lib/gesture-zones.ts): the
    // side zones adjust brightness or volume, the middle stays free, and a tap
    // shows or hides the playback controls.
    var startY = 0f
    var startX = 0f
    // In percent, on the system slider's scale.
    var brightness = 0
    var moved = false
    // What a touch started, "brightness" or "volume", and whether on the left.
    var swipe: Pair<String, Boolean>? = null
    val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    var volume = 0
    // Until this player sets its own value, the window follows the system brightness.
    fun currentBrightness(): Int =
      window.attributes.screenBrightness.takeIf { it >= 0 }?.let { linearToGamma(it) }
        ?: try {
          linearToGamma(Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f)
        } catch (_: Exception) {
          50
        }
    // The zones the user set, shared with the YouTube player. Only the screen
    // edges stay out of them: Android keeps those for its own gestures.
    fun swipeAt(x: Float, y: Float): Pair<String, Boolean>? {
      val width = view.width
      val height = view.height
      if (width <= 0 || height <= 0) return null
      val edgeX = GESTURE_EDGE_X_DP * density
      val edgeY = GESTURE_EDGE_Y_DP * density
      if (x < edgeX || x > width - edgeX || y < edgeY || y > height - edgeY) return null
      val left = x < width * (options.gestureLeftEnd / 100.0)
      val action = when {
        left -> options.gestureLeftAction
        x > width * (options.gestureRightStart / 100.0) -> options.gestureRightAction
        else -> return null
      }
      return if (action == "brightness" || action == "volume") action to left else null
    }
    // Clear of the screen edges Android keeps for itself.
    fun inGestureArea(x: Float, y: Float): Boolean {
      val edgeX = GESTURE_EDGE_X_DP * density
      val edgeY = GESTURE_EDGE_Y_DP * density
      return x >= edgeX && x <= view.width - edgeX && y >= edgeY && y <= view.height - edgeY
    }
    // The player view sees the double tap before its own controls: with the
    // controller visible it would otherwise swallow the gesture.
    // Consecutive double-taps on the same side add up (+10, +20, +30...).
    // Seeking from the last target, not the live position, matters: the
    // player has not necessarily caught up with the previous jump yet.
    var seekBurstAt = 0L
    var seekBurstTarget = 0L
    var seekBurstDirection = 0
    var seekBurstCount = 0
    view.onDoubleTap = { x ->
      val direction = if (x < view.width / 2f) -1 else 1
      val now = SystemClock.uptimeMillis()
      val duration = player.duration
      val max = if (duration > 0) duration else Long.MAX_VALUE
      if (seekBurstCount > 0 && direction == seekBurstDirection && now - seekBurstAt <= 1_500L) {
        seekBurstCount += 1
        seekBurstTarget = (seekBurstTarget + direction * SEEK_STEP_MS).coerceIn(0L, max)
      } else {
        seekBurstDirection = direction
        seekBurstCount = 1
        seekBurstTarget = (player.currentPosition + direction * SEEK_STEP_MS).coerceIn(0L, max)
      }
      seekBurstAt = now
      player.seekTo(seekBurstTarget)
      showSeek(direction * SEEK_STEP_MS * seekBurstCount)
    }
    view.onLongPressStart = {
      if (locked || !player.isPlaying) {
        false
      } else {
        speedBeforeHold = speed
        speed = 2f
        player.setPlaybackSpeed(2f)
        speedBadge.text = "2×"
        speedBadge.visibility = View.VISIBLE
        true
      }
    }
    view.onLongPressEnd = {
      speedBeforeHold?.let { previous ->
        speedBeforeHold = null
        speed = previous
        player.setPlaybackSpeed(previous)
        speedBadge.visibility = View.GONE
        rebuild()
      }
    }
    // Pinch to resize and the speed drag, the YouTube player's
    // (lib/player-gestures.ts): spreading the fingers twice as far crosses the
    // whole zoom range; a second finger turns a swipe into a resize.
    var pinchSpan = 0f
    var pinchLevel = 0f
    var pinchLeft = false
    var dragFrom = -1f
    var dragX = 0f
    var dragY = 0f
    var dragActive = false
    var dragChanged = false
    val speedStart = SPEED_DRAG_START_DP * density
    val speedRange = SPEED_DRAG_RANGE_DP * density
    fun spanOf(event: MotionEvent): Float =
      hypot((event.getX(0) - event.getX(1)).toDouble(), (event.getY(0) - event.getY(1)).toDouble()).toFloat()
    view.setOnTouchListener { _, event ->
      if (locked) return@setOnTouchListener true
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startX = event.x
          startY = event.y
          brightness = currentBrightness()
          volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
          swipe = if (options.gestures) swipeAt(event.x, event.y) else null
          moved = false
          // The speed drag starts where no side gesture claims the touch.
          dragFrom = if (swipe == null && inGestureArea(event.x, event.y)) speed else -1f
          dragX = event.x
          dragY = event.y
          dragActive = false
          dragChanged = false
          // Let the player view handle single taps: it shows and hides its bar.
          false
        }
        MotionEvent.ACTION_POINTER_DOWN -> {
          if (event.pointerCount != 2) return@setOnTouchListener false
          pinchSpan = spanOf(event)
          pinchLevel = zoom.toFloat()
          pinchLeft = event.getX(0) + event.getX(1) < view.width
          swipe = null
          moved = false
          if (dragActive && speed != dragFrom) {
            speed = dragFrom
            player.setPlaybackSpeed(speed)
            dragChanged = true
          }
          dragActive = false
          dragFrom = -1f
          true
        }
        MotionEvent.ACTION_MOVE -> {
          if (pinchSpan > 0f) {
            // The pinch lasts until the last finger lifts.
            if (event.pointerCount >= 2) {
              val span = spanOf(event)
              // Doubling the distance between the fingers crosses the whole range, halving it too.
              // Measured from the last position: at either end, reversing moves the picture back at once.
              val level = (pinchLevel + 100f * log2(span / pinchSpan)).coerceIn(0f, 100f)
              pinchSpan = span
              pinchLevel = level
              zoom = level.roundToInt()
              applyZoom()
              showReadout("", "$zoom %", zoom, pinchLeft)
            }
            return@setOnTouchListener true
          }
          if (dragFrom >= 0f) {
            val dx = event.x - dragX
            val dy = event.y - dragY
            if (!dragActive) {
              // Up or down is the player's, not a speed change.
              if (abs(dy) >= PLAYER_SWIPE_START_DP * density && abs(dy) >= abs(dx) * GESTURE_VERTICAL_DOMINANCE) {
                dragFrom = -1f
                return@setOnTouchListener false
              }
              if (abs(dx) < speedStart || abs(dx) <= abs(dy) * GESTURE_VERTICAL_DOMINANCE) return@setOnTouchListener false
              dragActive = true
            }
            // Skip the recognition distance so starting the gesture does not jump in speed.
            val travel = sign(dx) * (abs(dx) - speedStart).coerceAtLeast(0f)
            val rate = (((dragFrom + travel / speedRange) * 100f).roundToInt() / 100f).coerceIn(1f, 2f)
            if (rate != speed) {
              speed = rate
              player.setPlaybackSpeed(speed)
              dragChanged = true
            }
            showReadout("", rateLabel(speed, french), ((speed - 1f) * 100f).roundToInt(), dragX < view.width / 2f)
            return@setOnTouchListener true
          }
          val (action, left) = swipe ?: return@setOnTouchListener false
          val dy = event.y - startY
          // Until the finger has clearly gone up or down, the player view keeps
          // the touch: a tap must still toggle the controls.
          val started = abs(dy) >= PLAYER_SWIPE_START_DP * density && abs(dy) >= abs(event.x - startX) * GESTURE_VERTICAL_DOMINANCE
          if (!moved && !started) return@setOnTouchListener false
          moved = true
          // The same travel as the YouTube gestures: at 1x, a quarter of the
          // height crosses the whole range.
          val delta = ((startY - event.y) / (view.height.coerceAtLeast(1) * GESTURE_TRAVEL_PER_RANGE)) * gestureScale
          if (action == "brightness") {
            val value = (brightness + delta * 100).roundToInt().coerceIn(0, 100)
            val params = window.attributes
            params.screenBrightness = gammaToLinear(value)
            window.attributes = params
            showGesture("☀", value, left)
          } else {
            val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val value = (volume + delta * max).roundToInt().coerceIn(0, max)
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0)
            showGesture("♪", if (max == 0) 0 else (100f * value / max).roundToInt(), left)
          }
          true
        }
        MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          // The pinch is over once the last finger lifts.
          if (pinchSpan > 0f) {
            if (event.actionMasked == MotionEvent.ACTION_POINTER_UP && event.pointerCount > 1) return@setOnTouchListener true
            pinchSpan = 0f
            dragFrom = -1f
            if (dragChanged) rebuild()
            dragChanged = false
            view.isPressed = false
            return@setOnTouchListener true
          }
          // A swipe or a drag is not a tap: neither may show or hide the controls at its end.
          val swiped = moved || dragActive
          val dragged = dragChanged
          moved = false
          dragActive = false
          dragChanged = false
          dragFrom = -1f
          swipe = null
          if (dragged) rebuild()
          if (!swiped) {
            false
          } else {
            view.isPressed = false
            true
          }
        }
        else -> false
      }
    }
    startTimeout = Runnable {
      val message = if (french) "Le flux ne démarre pas. Retour au navigateur." else "The stream did not start. Returning to the browser."
      failStream(message)
    }
    player.addListener(object : Player.Listener {
      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_READY &&
          (!player.playWhenReady || player.currentTracks.groups.none { it.type == C.TRACK_TYPE_VIDEO })
        ) markStarted()
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updatePlayerNotification()
      }

      override fun onRenderedFirstFrame() {
        markStarted()
      }

      override fun onVideoSizeChanged(videoSize: VideoSize) {
        applyZoom()
      }

      override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
        languageDialog?.dismiss()
        if (tracks.groups.isEmpty()) {
          rebuild()
          return
        }
        // The rendition list arrives with the stream: the quality buttons follow it.
        if (wantedHeight == LOWEST_BITRATE) applyQuality()
        else if (wantedHeight != null && wantedHeight !in heights()) {
          wantedHeight = null
          applyQuality()
        }
        rebuild()
      }

      override fun onPlayerError(error: PlaybackException) {
        val cause = error.cause
        val status = (cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode
        Log.w(PKWEB_TAG, "stream playback failed: ${error.errorCodeName}" + (status?.let { " HTTP $it" } ?: ""))
        val reason = when {
          status == 401 || status == 403 ->
            if (french) "Le site refuse ce flux (HTTP $status). Le lecteur du site peut le lire."
            else "The site refused this stream (HTTP $status). The site player may play it."
          status != null ->
            if (french) "Flux indisponible (HTTP $status). Essayez le lecteur du site."
            else "Stream unavailable (HTTP $status). Try the site player."
          cause is ParserException ->
            if (french) "Format de flux non pris en charge. Essayez le lecteur du site."
            else "Unsupported stream format. Try the site player."
          french -> "Ce flux ne démarre pas seul. Essayez le lecteur du site."
          else -> "This stream cannot play separately. Try the site player."
        }
        failStream(reason)
      }
    })
    ViewCompat.setOnApplyWindowInsetsListener(topBar) { _, insets ->
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      topBar.updatePadding(top = safe.top + 6.dp())
      insets
    }
    // The top readout sits right under that bar, cutout included.
    ViewCompat.setOnApplyWindowInsetsListener(topHud) { _, insets ->
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val params = topHud.layoutParams as FrameLayout.LayoutParams
      params.topMargin = safe.top + 58.dp()
      topHud.layoutParams = params
      insets
    }

    fun hideSystemBars() {
      WindowCompat.setDecorFitsSystemWindows(window, false)
      WindowCompat.getInsetsController(window, window.decorView).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsetsCompat.Type.systemBars())
      }
    }
    fun showSystemBars() {
      WindowCompat.setDecorFitsSystemWindows(window, true)
      WindowCompat.getInsetsController(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
    }

    fun setPipMode(inPictureInPicture: Boolean) {
      if (inPictureInPicture) {
        languageDialog?.dismiss()
        topBar.animate().cancel()
        topBar.visibility = View.GONE
        hideGestureHud()
        seekHud.visibility = View.GONE
        speedBadge.visibility = View.GONE
        view.useController = false
        hideMiniBar()
        miniTouch.visibility = View.GONE
      } else if (minimized) {
        // Back from the system window: the stream returns to its corner.
        miniSuspended = false
        applyLayout()
        showSystemBars()
        miniTouch.visibility = View.VISIBLE
      } else {
        view.useController = !locked
        if (!locked) {
          topBar.visibility = View.VISIBLE
          topBar.alpha = 1f
        }
        // The expanded window gets its system bars back: hide them again.
        window.decorView.postDelayed({ if (!closed && !minimized) hideSystemBars() }, 100)
      }
    }

    enterPip = {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.isInPictureInPictureMode) {
        val size = player.videoSize
        val ratio = if (size.width > 0 && size.height > 0) {
          size.width.toFloat() / size.height
        } else {
          16f / 9f
        }
        val params = android.app.PictureInPictureParams.Builder()
          .setAspectRatio(android.util.Rational((ratio.coerceIn(1f / 2.39f, 2.39f) * 1000).toInt(), 1000))
          .build()
        // The pinned window is all picture: a player resting in the corner
        // takes the whole window again for the duration.
        val fromCorner = minimized && !miniSuspended
        if (fromCorner) {
          miniSuspended = true
          hideMiniBar()
          miniTouch.visibility = View.GONE
          topBar.animate().cancel()
          topBar.visibility = View.GONE
          hideGestureHud()
          seekHud.visibility = View.GONE
          speedBadge.visibility = View.GONE
          view.useController = false
          applyLayout()
        }
        val entered = try {
          activity.enterPictureInPictureMode(params)
        } catch (error: Exception) {
          Log.w(PKWEB_TAG, "Unable to enter picture-in-picture", error)
          false
        }
        if (!entered && fromCorner) {
          miniSuspended = false
          applyLayout()
          miniTouch.visibility = View.VISIBLE
        }
      }
    }

    var backCallback: androidx.activity.OnBackPressedCallback? = null
    closePlayer = {
      if (!closed) {
        closed = true
        val stoppedAt = positionMs()
        val length = durationMs()
        activeSession = null
        backCallback?.remove()
        languageDialog?.dismiss()
        content.removeView(root)
        showSystemBars()
        window.attributes = window.attributes.apply { screenBrightness = originalBrightness }
        handler.removeCallbacks(startTimeout)
        handler.removeCallbacks(prefetchCheck)
        handler.removeCallbacks(progressTick)
        cancelPrefetch()
        root.removeCallbacks(hideHud)
        hideMiniBar()
        view.player = null
        player.release()
        notificationManager.cancel(PLAYER_MEDIA_TAG, PLAYER_MEDIA_ID)
        playerSession?.release()
        playerSession = null
        // false means the stream never started: the caller can offer the site player.
        listener.closed(!failed, zoom, currentIndex, stoppedAt, length)
      }
    }
    backCallback = object : androidx.activity.OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        closePlayer()
      }
    }
    shrink = { value ->
      if (!closed && minimized != value) {
        minimized = value
        hideMiniBar()
        hideGestureHud()
        seekHud.visibility = View.GONE
        speedBadge.visibility = View.GONE
        topBar.animate().cancel()
        topBar.visibility = View.GONE
        if (value) {
          val size = player.videoSize
          if (size.width > 0 && size.height > 0) miniRatio = size.width.toFloat() / size.height
          // The corner player has no lock of its own: everything comes back on expanding.
          locked = false
          lock.setImageResource(R.drawable.pk_ic_lock_open)
          lock.contentDescription = lockTitle
          close.visibility = View.VISIBLE
          mini.visibility = View.VISIBLE
          pip.visibility = View.VISIBLE
          scroller.visibility = View.VISIBLE
          view.useController = false
          miniTouch.visibility = View.VISIBLE
          // The page underneath is usable again, status and navigation bars included.
          showSystemBars()
          backCallback?.remove()
          if (!miniHintShown) {
            miniHintShown = true
            val hint = if (french) {
              "Mini-lecteur dans l’application. Touchez la vidéo pour ses commandes."
            } else {
              "Mini player inside the app. Tap the video for its controls."
            }
            Toast.makeText(activity, hint, Toast.LENGTH_SHORT).show()
          }
        } else {
          miniTouch.visibility = View.GONE
          view.useController = true
          // Back full screen, the controls are up and fold again on their own.
          view.showController()
          topBar.visibility = View.VISIBLE
          topBar.alpha = 1f
          hideSystemBars()
          (activity as? androidx.activity.ComponentActivity)?.onBackPressedDispatcher?.addCallback(backCallback!!)
        }
        applyLayout()
        // The system bars change the room the corner moves in: place it again
        // once the window has settled.
        root.post { if (!closed && minimized) applyLayout() }
      }
    }
    (activity as? androidx.activity.ComponentActivity)?.onBackPressedDispatcher?.addCallback(backCallback!!)
    activeSession = ActiveSession(activity, enterPip, ::setPipMode, closePlayer, { player.pause() }) { minimized }
    content.addView(root, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    // The activity window only takes an inset request once it has the focus.
    hideSystemBars()
    window.decorView.postDelayed({ if (!closed) hideSystemBars() }, 250)
    loadStream(initialIndex, options.startPositionMs.toLong().takeIf { it > 0 } ?: C.TIME_UNSET)
  }
}
