package expo.modules.pkweb

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.Format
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
  private const val LOWEST_BITRATE = 0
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

  private data class StreamPosition(val index: Int, val positionMs: Long, val playWhenReady: Boolean)

  fun show(
    activity: Activity,
    sources: List<PKVideoSource>,
    initialIndex: Int,
    initialResizeMode: String,
    onClosed: (Boolean, String) -> Unit,
  ) {
    require(initialIndex in sources.indices)
    require(sources.all { it.url.startsWith("https://") || it.url.startsWith("http://") })
    var failed = false
    val french = Locale.getDefault().language == "fr"
    val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    val trackSelector = DefaultTrackSelector(activity)
    val player = ExoPlayer.Builder(activity).setTrackSelector(trackSelector).build()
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
    // The player keeps its own transport controls. These settings live above the video.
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
    val options = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
    var expanded: Button? = null
    fun hideOptions() {
      expanded?.isSelected = false
      expanded = null
      options.removeAllViews()
    }

    fun choices(trigger: Button, title: String, labels: List<String>, current: Int, note: String? = null, select: (Int) -> Unit) {
      if (expanded === trigger) { hideOptions(); return }
      hideOptions()
      expanded = trigger
      trigger.isSelected = true
      fun caption(value: String, prominent: Boolean) = TextView(activity).apply {
        text = value
        textSize = if (prominent) 15f else 13f
        setTextColor(if (prominent) Color.WHITE else 0xFFD4D4D8.toInt())
        setPadding(8.dp(), 6.dp(), 8.dp(), 6.dp())
      }
      options.addView(caption(title, true))
      val grid = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
      val columns = minOf(4, labels.size)
      labels.chunked(columns).forEachIndexed { rowIndex, labelsInRow ->
        val row = LinearLayout(activity)
        labelsInRow.forEachIndexed { column, label ->
          val index = rowIndex * columns + column
          val button = action(label).apply {
            isSelected = index == current
            fun backgroundWith(color: Int, outline: Int) = GradientDrawable().apply {
              cornerRadius = 9.dp().toFloat()
              setColor(color)
              setStroke(1.dp(), outline)
            }
            val color = if (isSelected) 0xFF4338CA.toInt() else 0xFF27272A.toInt()
            val outline = if (isSelected) 0xFFA5B4FC.toInt() else 0xFF52525B.toInt()
            background = StateListDrawable().apply {
              addState(intArrayOf(android.R.attr.state_focused), backgroundWith(color, Color.WHITE))
              addState(intArrayOf(android.R.attr.state_pressed), backgroundWith(0xFF3730A3.toInt(), Color.WHITE))
              addState(intArrayOf(), backgroundWith(color, outline))
            }
            setOnClickListener { hideOptions(); select(index) }
          }
          row.addView(button, LinearLayout.LayoutParams(0, 46.dp(), 1f).apply { setMargins(3.dp(), 3.dp(), 3.dp(), 3.dp()) })
        }
        grid.addView(row)
      }
      val gridHeight = 52.dp() * ((labels.size + columns - 1) / columns)
      options.addView(ScrollView(activity).apply { addView(grid) }, LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, minOf(gridHeight, 168.dp(), root.height.coerceAtLeast(144.dp()) / 3),
      ))
      note?.let { options.addView(caption(it, false)) }
    }

    val activeResizeLabel = if (french) "Format d’image" else "Display mode"
    resize.contentDescription = "$activeResizeLabel : ${resize.text}"
    close.contentDescription = if (french) "Fermer le lecteur" else "Close player"
    quality.contentDescription = if (french) "Qualité : Auto" else "Quality: Auto"
    speed.contentDescription = if (french) "Vitesse : 1×" else "Speed: 1×"
    var wantedHeight: Int? = null
    var seeking = false

    fun videoFormats(): List<Format> = player.currentTracks.groups
      .filter { it.type == C.TRACK_TYPE_VIDEO }
      .flatMap { group ->
        (0 until group.length).mapNotNull { index ->
          if (group.isTrackSupported(index)) group.getTrackFormat(index) else null
        }
      }
    fun heights() = videoFormats().map { it.height }.filter { it > 0 }.distinct().sorted()
    val economy = if (french) "Éco" else "Data saver"
    val qualityTitle = if (french) "Qualité vidéo" else "Video quality"

    fun qualityLabel(height: Int?) = when (height) {
      null -> "Auto"
      LOWEST_BITRATE -> economy
      else -> "${height}p"
    }

    fun applyQuality(height: Int?) {
      wantedHeight = height
      val parameters = trackSelector.buildUponParameters()
        .clearVideoSizeConstraints()
        .setForceHighestSupportedBitrate(false)
        .setForceLowestBitrate(height == LOWEST_BITRATE)
      val cap = if (height == LOWEST_BITRATE) heights().firstOrNull() else height
      cap?.let { parameters.setMaxVideoSize(Int.MAX_VALUE, it) }
      trackSelector.setParameters(parameters)
      quality.text = qualityLabel(height)
      quality.contentDescription = "$qualityTitle : ${quality.text}"
    }

    resize.setOnClickListener {
      choices(resize, activeResizeLabel, RESIZE_MODES.map { resizeLabel(it, french) }, RESIZE_MODES.indexOf(resizeName)) { index ->
        resizeName = RESIZE_MODES[index]
        view.resizeMode = resizeFor(resizeName)
        resize.text = resizeLabel(resizeName, french)
        resize.contentDescription = "$activeResizeLabel : ${resize.text}"
      }
    }

    quality.setOnClickListener {
      val formats = videoFormats()
      val multipleRenditions = formats.distinctBy { it.height to it.bitrate }.size > 1
      val renditions = listOf<Int?>(null) +
        (if (multipleRenditions || wantedHeight == LOWEST_BITRATE) listOf(LOWEST_BITRATE) else emptyList()) +
        heights()
      val note = if (multipleRenditions) {
        if (french) "Éco privilégie le débit le plus bas du flux." else "Data saver prefers the stream’s lowest bitrate."
      } else {
        if (french) "Ce flux ne fournit pas de version plus légère." else "This stream does not offer a lower-bitrate version."
      }
      choices(quality, qualityTitle, renditions.map(::qualityLabel), renditions.indexOf(wantedHeight), note) { index ->
        applyQuality(renditions[index])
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
      hideOptions()
      lock.text = if (locked) "🔒" else "🔓"
      view.useController = !locked
      // The hidden buttons keep their space so the lock stays under the same finger.
      speed.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      quality.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      resize.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      streams.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      close.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      seek.isEnabled = !locked
      seek.alpha = if (locked) 0.4f else 1f
    }
    speed.setOnClickListener {
      val rates = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
      val labels = rates.map { "${it.toString().removeSuffix(".0")}×" }
      val title = if (french) "Vitesse de lecture" else "Playback speed"
      choices(speed, title, labels, rates.indexOf(player.playbackParameters.speed)) { index ->
        player.setPlaybackSpeed(rates[index])
        speed.text = labels[index]
        speed.contentDescription = "$title : ${speed.text}"
      }
    }
    close.setOnClickListener { dialog.dismiss() }
    if (sources.size > 1) controls.addView(streams, LinearLayout.LayoutParams(0, 48.dp(), 1.2f))
    controls.addView(resize, LinearLayout.LayoutParams(0, 48.dp(), 1.5f))
    for (button in listOf(quality, speed, lock, close)) {
      controls.addView(button, LinearLayout.LayoutParams(0, 48.dp(), if (button === quality) 1.4f else 1f))
    }
    val panel = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(0xF0121215.toInt())
      setPadding(12, 4, 12, 4)
      addView(seekRow, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(controls, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(options, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    root.addView(panel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))

    // Keep the position and the time labels in step with the player.
    val handler = Handler(Looper.getMainLooper())
    var currentIndex = initialIndex
    var currentStarted = false
    var previousStream: StreamPosition? = null
    lateinit var startTimeout: Runnable

    fun loadStream(index: Int, positionMs: Long = C.TIME_UNSET, playWhenReady: Boolean = true) {
      val source = sources[index]
      currentIndex = index
      currentStarted = false
      streams.contentDescription = if (french) "Flux : ${source.label}" else "Stream: ${source.label}"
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
      val media = DefaultMediaSourceFactory(activity).setDataSourceFactory(http).createMediaSource(MediaItem.fromUri(source.url))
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
        dialog.dismiss()
      }
    }

    streams.setOnClickListener {
      val title = if (french) "Flux détectés" else "Detected streams"
      choices(streams, title, sources.map { it.label }, currentIndex) { index ->
        if (index != currentIndex) {
          if (currentStarted) {
            val position = if (player.playbackState == Player.STATE_ENDED) 0 else player.currentPosition
            previousStream = StreamPosition(currentIndex, position, player.playWhenReady)
          }
          loadStream(index)
        }
      }
    }
    val follow = object : Runnable {
      override fun run() {
        if (!dialog.isShowing) return
        val duration = player.duration.coerceAtLeast(0)
        if (!seeking) {
          val position = if (duration > 0) ((player.currentPosition.toDouble() / duration) * SEEK_STEPS)
            .roundToInt().coerceIn(0, SEEK_STEPS) else 0
          if (seek.progress != position) seek.progress = position
        }
        val elapsedText = clock(player.currentPosition)
        val totalText = clock(duration)
        if (elapsed.text != elapsedText) elapsed.text = elapsedText
        if (total.text != totalText) total.text = totalText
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

      override fun onRenderedFirstFrame() {
        markStarted()
      }

      override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
        val wanted = wantedHeight
        if (tracks.groups.isEmpty()) return
        if (wanted == LOWEST_BITRATE) applyQuality(wanted)
        else if (wanted != null && wanted !in heights()) applyQuality(null)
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
    dialog.setContentView(root)
    dialog.setOnKeyListener { _, key, event ->
      if (key == KeyEvent.KEYCODE_BACK && expanded != null) {
        if (event.action == KeyEvent.ACTION_UP) hideOptions()
        true
      } else false
    }
    dialog.setOnDismissListener {
      handler.removeCallbacks(follow)
      handler.removeCallbacks(startTimeout)
      hud.removeCallbacks(hideHud)
      view.player = null
      player.release()
      // false means the stream never started: the caller can offer the site player.
      onClosed(!failed, resizeName)
    }
    fun hideSystemBars(window: android.view.Window) {
      WindowCompat.setDecorFitsSystemWindows(window, false)
      WindowCompat.getInsetsController(window, window.decorView).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsetsCompat.Type.systemBars())
      }
    }
    dialog.setOnShowListener {
      dialog.window?.let { window ->
        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
        // A window only takes an inset request once it has the focus.
        hideSystemBars(window)
        window.decorView.postDelayed({ if (dialog.isShowing) hideSystemBars(window) }, 250)
      }
    }
    dialog.show()
    handler.post(follow)
    loadStream(initialIndex)
  }
}
