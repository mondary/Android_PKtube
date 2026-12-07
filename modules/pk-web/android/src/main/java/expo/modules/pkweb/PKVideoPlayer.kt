package expo.modules.pkweb

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/** m:ss, or h:mm:ss for a long stream. */
private fun clock(ms: Long): String {
  val total = (ms.coerceAtLeast(0) / 1000).toInt()
  val hours = total / 3600
  val minutes = (total % 3600) / 60
  val seconds = total % 60
  return if (hours > 0) "%d:%02d:%02d".format(hours, minutes, seconds) else "%d:%02d".format(minutes, seconds)
}

/** Full-screen player for the streams the browser detects; the page that hosted them is the referer. */
internal object PKVideoPlayer {
  private const val SEEK_STEPS = 1000
  private val RESIZE_MODES = listOf("fit", "zoom", "fill")

  private fun resizeFor(mode: String): Int = when (mode) {
    "zoom" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
    "fill" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
    else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
  }

  private fun resizeLabel(mode: String, french: Boolean): String = when (mode) {
    "zoom" -> if (french) "Rempli" else "Fill"
    "fill" -> if (french) "Étiré" else "Stretch"
    else -> if (french) "Ajusté" else "Fit"
  }

  // The engine's own user agent is not a browser's: many sites answer it with a 403.
  private const val MOBILE_UA =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

  fun show(
    activity: Activity,
    url: String,
    referer: String,
    userAgent: String,
    cookies: String,
    initialResizeMode: String,
    canChooseStream: Boolean,
    onClosed: (Boolean, String, Boolean) -> Unit,
  ) {
    require(url.startsWith("https://") || url.startsWith("http://"))
    var failed = false
    var chooseStream = false
    val french = Locale.getDefault().language == "fr"
    val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    // What the page's own player would send: its frame as the referer, its
    // origin, its browser user agent and its cookies.
    val origin = if (referer.startsWith("http")) {
      runCatching { java.net.URI(referer) }.getOrNull()?.let { "${it.scheme}://${it.authority}" }
    } else null
    val headers = buildMap {
      if (referer.startsWith("http")) put("Referer", referer)
      origin?.let { put("Origin", it) }
      put("User-Agent", userAgent.ifBlank { MOBILE_UA })
      if (cookies.isNotBlank()) put("Cookie", cookies)
    }
    val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setDefaultRequestProperties(headers)
    val trackSelector = DefaultTrackSelector(activity)
    val player = ExoPlayer.Builder(activity)
      .setTrackSelector(trackSelector)
      .setMediaSourceFactory(DefaultMediaSourceFactory(activity).setDataSourceFactory(http))
      .build()
    var resizeName = if (initialResizeMode == "zoom" || initialResizeMode == "fill") initialResizeMode else "fit"
    val view = PlayerView(activity).apply {
      this.player = player
      setBackgroundColor(Color.BLACK)
      this.resizeMode = resizeFor(resizeName)
      setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
    }
    val root = FrameLayout(activity).apply {
      setBackgroundColor(Color.BLACK)
      addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    }

    // Gesture readout: the icon, the value and a vertical level, as in the
    // player the user asked to match.
    val density = activity.resources.displayMetrics.density
    fun Int.dp() = (this * density).roundToInt()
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
    val hideHud = Runnable { hud.visibility = View.GONE }
    fun showGesture(icon: String, percent: Int) {
      hudIcon.text = icon
      hudValue.text = percent.toString()
      val level = percent.coerceIn(0, 100)
      barFill.layoutParams = FrameLayout.LayoutParams(barWidth, (barHeight * level / 100f).toInt(), Gravity.BOTTOM)
      hud.visibility = View.VISIBLE
      hud.removeCallbacks(hideHud)
      hud.postDelayed(hideHud, 1_200)
    }

    fun action(label: String) = Button(activity).apply {
      text = label
      background = null
      isAllCaps = false
      setTextColor(Color.WHITE)
      textSize = 14f
      minimumWidth = 0
      minWidth = 0
      setPadding(4.dp(), 0, 4.dp(), 0)
    }
    fun choices(anchor: View, labels: List<String>, current: Int, select: (Int) -> Unit) {
      PopupMenu(activity, anchor).apply {
        labels.forEachIndexed { index, label -> menu.add(0, index, index, label) }
        menu.setGroupCheckable(0, true, true)
        if (current in labels.indices) menu.getItem(current).isChecked = true
        setOnMenuItemClickListener { select(it.itemId); true }
        show()
      }
    }
    // The player keeps its own controls for the bottom sheet, and gains this
    // row on top: the position bar and the rendition choices, with the speed.
    val seek = SeekBar(activity).apply {
      max = SEEK_STEPS
      progress = 0
      contentDescription = if (french) "Position de lecture" else "Playback position"
      // The dialog theme carries no accent colour: tint the bar for a dark screen.
      progressTintList = android.content.res.ColorStateList.valueOf(0xFF818CF8.toInt())
      progressBackgroundTintList = android.content.res.ColorStateList.valueOf(0x40FFFFFF)
      thumbTintList = android.content.res.ColorStateList.valueOf(Color.WHITE)
    }
    val elapsed = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 12f
      text = clock(0)
    }
    val total = TextView(activity).apply {
      setTextColor(Color.WHITE)
      textSize = 12f
      text = clock(0)
    }
    val seekRow = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      addView(elapsed, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(seek, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
      addView(total, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    val controls = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }
    var locked = false
    val lock = action("🔓")
    val speed = action("1×")
    val quality = action("Auto")
    val resize = action(resizeLabel(resizeName, french))
    val close = action("✕")
    val streams = action(if (french) "Flux" else "Streams")
    resize.contentDescription = if (french) "Format d’image : ${resize.text}" else "Display mode: ${resize.text}"
    streams.setOnClickListener {
      chooseStream = true
      dialog.dismiss()
    }
    var wantedHeight: Int? = null
    var seeking = false

    fun heights(): List<Int> = player.currentTracks.groups
      .filter { it.type == C.TRACK_TYPE_VIDEO }
      .flatMap { group ->
        (0 until group.length).mapNotNull { index ->
          if (group.isTrackSupported(index)) group.getTrackFormat(index).height.takeIf { it > 0 } else null
        }
      }
      .distinct()
      .sortedDescending()

    fun applyQuality(height: Int?) {
      wantedHeight = height
      val parameters = trackSelector.buildUponParameters()
      if (height == null) {
        parameters.clearVideoSizeConstraints().setForceHighestSupportedBitrate(false)
        quality.text = "Auto"
      } else {
        // A cap: the best rendition at or below that height is played.
        parameters.setMaxVideoSize(Int.MAX_VALUE, height).setForceHighestSupportedBitrate(false)
        quality.text = "${height}p"
      }
      trackSelector.setParameters(parameters)
    }

    resize.setOnClickListener {
      choices(resize, RESIZE_MODES.map { resizeLabel(it, french) }, RESIZE_MODES.indexOf(resizeName)) { index ->
        resizeName = RESIZE_MODES[index]
        view.resizeMode = resizeFor(resizeName)
        resize.text = resizeLabel(resizeName, french)
        resize.contentDescription = if (french) "Format d’image : ${resize.text}" else "Display mode: ${resize.text}"
      }
    }

    quality.setOnClickListener {
      val options = listOf<Int?>(null) + heights()
      choices(quality, options.map { it?.let { height -> "${height}p" } ?: "Auto" }, options.indexOf(wantedHeight)) { index ->
        applyQuality(options[index])
      }
    }

    seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
      override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
        if (!fromUser) return
        seeking = true
        val duration = player.duration
        if (duration > 0) elapsed.text = clock(duration * value / SEEK_STEPS)
      }

      override fun onStartTrackingTouch(bar: SeekBar) {
        seeking = true
      }

      override fun onStopTrackingTouch(bar: SeekBar) {
        val duration = player.duration
        if (duration > 0) player.seekTo(duration * bar.progress / SEEK_STEPS)
        seeking = false
      }
    })

    lock.setOnClickListener {
      locked = !locked
      lock.text = if (locked) "🔒" else "🔓"
      view.useController = !locked
      // The hidden buttons keep their space so the lock stays under the same finger.
      speed.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      quality.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      resize.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      if (canChooseStream) streams.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      close.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      seek.isEnabled = !locked
      seek.alpha = if (locked) 0.4f else 1f
    }
    speed.setOnClickListener {
      val rates = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
      val labels = rates.map { "${it.toString().removeSuffix(".0")}×" }
      choices(speed, labels, rates.indexOf(player.playbackParameters.speed)) { index ->
        player.setPlaybackSpeed(rates[index])
        speed.text = labels[index]
      }
    }
    close.setOnClickListener { dialog.dismiss() }
    if (canChooseStream) controls.addView(streams, LinearLayout.LayoutParams(0, 48.dp(), 1.2f))
    controls.addView(resize, LinearLayout.LayoutParams(0, 48.dp(), 1.5f))
    for (button in listOf(quality, speed, lock, close)) {
      controls.addView(button, LinearLayout.LayoutParams(0, 48.dp(), 1f))
    }
    val panel = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(0x99000000.toInt())
      setPadding(12, 4, 12, 4)
      addView(seekRow, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(controls, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    root.addView(panel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))

    // Keep the position and the time labels in step with the player.
    val handler = Handler(Looper.getMainLooper())
    val follow = object : Runnable {
      override fun run() {
        if (!dialog.isShowing) return
        val duration = player.duration.coerceAtLeast(0)
        if (!seeking && duration > 0) {
          seek.progress = ((player.currentPosition.toDouble() / duration) * SEEK_STEPS).roundToInt().coerceIn(0, SEEK_STEPS)
        }
        elapsed.text = clock(player.currentPosition)
        total.text = clock(duration)
        handler.postDelayed(this, 500)
      }
    }

    // Left half: brightness. Right half: volume. A tap shows or hides the playback controls.
    var startY = 0f
    var startX = 0f
    var brightness = 0f
    var moved = false
    val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    var volume = 0
    view.setOnTouchListener { _, event ->
      if (locked) return@setOnTouchListener true
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startX = event.x
          startY = event.y
          // Until this player sets its own value, the window follows the system brightness.
          brightness = dialog.window?.attributes?.screenBrightness?.takeIf { it >= 0 }
            ?: Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f
          volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val delta = (startY - event.y) / view.height.coerceAtLeast(1)
          if (abs(delta) > 0.03f) {
            moved = true
            if (startX < view.width / 2f) {
              val value = (brightness + delta).coerceIn(0.01f, 1f)
              dialog.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = value
                window.attributes = params
              }
              showGesture("☀", (value * 100).roundToInt())
            } else {
              val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
              val value = (volume + delta * max).roundToInt().coerceIn(0, max)
              audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0)
              showGesture(if (value == 0) "🔇" else "🔈", if (max == 0) 0 else 100 * value / max)
            }
          }
          true
        }
        MotionEvent.ACTION_UP -> {
          // This listener owns the surface; the player view's own click toggles its controls.
          if (!moved) view.performClick()
          true
        }
        else -> true
      }
    }
    val startTimeout = Runnable {
      failed = true
      val message = if (french) "Le flux ne démarre pas. Retour au navigateur." else "The stream did not start. Returning to the browser."
      Toast.makeText(activity, message, Toast.LENGTH_LONG).show()
      dialog.dismiss()
    }
    player.addListener(object : Player.Listener {
      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_READY && player.videoSize.width == 0 &&
          player.currentTracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }
        ) handler.removeCallbacks(startTimeout)
      }

      override fun onRenderedFirstFrame() {
        handler.removeCallbacks(startTimeout)
      }

      override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
        // A new rendition list can drop the one the user picked.
        val wanted = wantedHeight
        if (wanted != null && wanted !in heights()) applyQuality(null)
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
        failed = true
        Toast.makeText(activity, reason, Toast.LENGTH_LONG).show()
        dialog.dismiss()
      }
    })
    dialog.setContentView(root)
    dialog.setOnDismissListener {
      handler.removeCallbacks(follow)
      handler.removeCallbacks(startTimeout)
      hud.removeCallbacks(hideHud)
      view.player = null
      player.release()
      // false means the stream never started: the caller can offer the site player.
      onClosed(!failed, resizeName, chooseStream)
    }
    dialog.show()
    handler.post(follow)
    dialog.window?.let { window ->
      window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
      WindowCompat.setDecorFitsSystemWindows(window, false)
      WindowCompat.getInsetsController(window, window.decorView).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsetsCompat.Type.systemBars())
      }
    }
    handler.postDelayed(startTimeout, 25_000)
    player.setMediaItem(MediaItem.fromUri(url))
    player.prepare()
    player.play()
  }
}
