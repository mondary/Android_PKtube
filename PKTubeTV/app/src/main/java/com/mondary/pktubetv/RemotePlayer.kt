package com.mondary.pktubetv

import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.TextureView
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.SubtitleView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import expo.modules.pkweb.mediatracks.MediaTracks
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.max
import kotlin.math.min

/** Owned by the LAN receiver screen. All calls, including replies, run on the UI thread. */
@androidx.annotation.OptIn(UnstableApi::class)
internal class RemotePlayer(private val activity: MainActivity, private val root: FrameLayout) {
  private var player: ExoPlayer? = null
  private var texture: TextureView? = null
  private var tracks: MediaTracks? = null
  private var captions: SubtitleView? = null
  private var shade: View? = null
  private var web: WebView? = null
  private var webFailed = false
  private var webPresented = false
  private var videoId = ""
  private var initialAudio: String? = null
  private var title = ""
  private var startMs = 0L
  private var autoplay = true
  private var rate = 1.0
  private var volume = 1.0
  private var muted = false
  private var brightness = 1.0
  private var zoom = 0
  private var quality = 0
  private var bufferMinutes = 5
  private var cacheMb = 0
  private var prefetchMinutes = 10
  private var currentUri: Uri? = null
  private var currentMime = ""
  private val handler = Handler(Looper.getMainLooper())
  private var prefetchCancelled = AtomicBoolean(true)
  private val activeWriter = AtomicReference<CacheWriter?>(null)
  private var prefetchThread: Thread? = null
  private var prefetchKey = ""
  private val prefetchCheck = object : Runnable {
    override fun run() {
      val exo = player ?: return
      maybeStartPrefetch(exo)
      handler.postDelayed(this, 5_000L)
    }
  }

  fun request(message: JSONObject, reply: (JSONObject) -> Unit) {
    val action = message.optString("action")
    if (action == "load") {
      reply(load(message))
      return
    }
    if (player == null && web == null && !webFailed) return reply(denied())
    val value = message.optDouble("value", Double.NaN)
    when (action) {
      "status", "play", "pause", "previous", "next" -> Unit
      "audio", "subtitles" -> {
        val text = action == "subtitles"
        val track = message.opt(if (text) "subtitleTrackId" else "audioTrackId") as? String ?: return reply(denied())
        if (message.optString("videoId", "") != videoId || track.length > 80) return reply(denied())
        player?.let { exo ->
          if (tracks?.select(text, track) != true) return reply(denied())
          return reply(mediaState(exo))
        }
        if (web == null || (!text && !AUDIO_ID.matches(track))) return reply(denied())
        return controlYouTube(action, 0, reply, track)
      }
      "quality" -> {
        if (!value.isFinite() || value % 1 != 0.0 || value < 0.0 || value > 4320.0) return reply(denied())
        val cap = value.toInt()
        val exo = player
        if (exo != null) {
          if (exo.playerError != null) return reply(denied())
          val heights = videoHeights(exo)
          if (cap > 0 && cap !in heights) return reply(denied())
          quality = cap
          applyExoQuality(exo, cap)
          return reply(mediaState(exo))
        }
        return controlYouTube("quality", cap.toLong(), reply)
      }
      "seek" -> if (!value.isFinite() || value < 0) return reply(denied())
      "zoom" -> {
        if (value !in -2.0..100.0 || value % 1 != 0.0) return reply(denied())
        zoom = value.toInt()
        resize()
      }
      "brightness" -> {
        if (value !in 0.0..1.0) return reply(denied())
        brightness = value
        shade?.alpha = dimming()
      }
      "volume" -> {
        if (value !in 0.0..1.0) return reply(denied())
        volume = value
        muted = false
        player?.volume = volume.toFloat()
      }
      "mute" -> {
        if (value != 0.0 && value != 1.0) return reply(denied())
        muted = value == 1.0
        player?.volume = if (muted) 0f else volume.toFloat()
      }
      "rate" -> {
        if (value !in 0.5..2.0) return reply(denied())
        rate = value
        player?.setPlaybackSpeed(rate.toFloat())
      }
      else -> return reply(denied())
    }
    control(action, if (action == "seek") value.toLong() else 0L, reply)
  }

  private fun load(message: JSONObject): JSONObject {
    val id = if (message.isNull("videoId")) "" else message.optString("videoId")
    val list = if (message.isNull("listId")) "" else message.optString("listId")
    val url = if (message.isNull("url")) "" else message.optString("url")
    val speed = message.optDouble("rate", rate)
    val position = message.optLong("position", 0).coerceAtLeast(0)
    if (speed !in 0.5..2.0) return denied()
    val wantedQuality = optionalInt(message, "quality", 0, 4320, 0)
    val wantedBufferMinutes = optionalInt(message, "bufferMinutes", 1, 30, 5)
    val wantedCacheMb = optionalInt(message, "cacheMb", 0, 8192, 0)
    val wantedPrefetchMinutes = optionalInt(message, "prefetchMinutes", 0, 120, 10)
    val uri = if (id.isNotEmpty()) {
      if (url.isNotEmpty() || !VIDEO_ID.matches(id) || !LIST_ID.matches(list)) return denied()
      Uri.Builder().scheme("https").authority("www.youtube.com").path("watch")
        .appendQueryParameter("v", id).appendQueryParameter("autoplay", "1").apply {
          if (list.isNotEmpty()) appendQueryParameter("list", list)
          // The watch page can otherwise reset an early seek when playback starts.
          if (position >= 1000) appendQueryParameter("t", "${position / 1000}s")
        }.build()
    } else {
      val source = Uri.parse(url)
      if (source.scheme != "http" || source.host.isNullOrBlank() || source.port !in 1..65535 ||
        source.userInfo != null || !PROXY_PATH.matches(source.encodedPath.orEmpty()) ||
        source.query != null || source.fragment != null) return denied()
      source
    }
    release()
    quality = wantedQuality
    bufferMinutes = wantedBufferMinutes
    cacheMb = wantedCacheMb
    prefetchMinutes = wantedPrefetchMinutes
    title = message.optString("title", "")
    videoId = id
    initialAudio = message.optString("audioTrackId", "").takeIf { AUDIO_ID.matches(it) }
    startMs = position
    rate = speed
    autoplay = true
    if (id.isNotEmpty()) {
      openYouTube(uri)
      addShade()
      return state()
    }
    val mime = message.optString("mime", "").substringBefore(';').trim().lowercase()
    openMedia(uri, if (mime.contains("mpegurl")) MimeTypes.APPLICATION_M3U8 else mime)
    addShade()
    return mediaState(requireNotNull(player))
  }

  private fun openMedia(uri: Uri, mime: String) {
    currentUri = uri
    currentMime = mime.lowercase()
    // Never let a manifest switch Media3 to a file/content source. All HLS
    // resources use the phone proxy; DASH may also name an HTTPS CDN.
    val upstream = resolvingFactory(uri, mime)
    val diskCache = StreamCache.get(activity, cacheMb)
    val source: DataSource.Factory = if (diskCache != null) {
      CacheDataSource.Factory()
        .setCache(diskCache)
        .setUpstreamDataSourceFactory(upstream)
        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    } else {
      upstream
    }
    val trackSelector = DefaultTrackSelector(activity)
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
    val exo = ExoPlayer.Builder(activity)
      .setTrackSelector(trackSelector)
      .setLoadControl(loadControl)
      .setMediaSourceFactory(DefaultMediaSourceFactory(source))
      .build()
    player = exo
    val view = TextureView(activity).apply {
      isOpaque = false
      keepScreenOn = true
      addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> resize() }
    }
    texture = view
    root.addView(view)
    exo.setVideoTextureView(view)
    tracks = MediaTracks(exo)
    // Keep text above the navigation bar, independent of the video crop.
    val subtitles = SubtitleView(activity).apply { setBottomPaddingFraction(0.105f) }
    captions = subtitles
    root.addView(subtitles)
    exo.addListener(object : Player.Listener {
      override fun onVideoSizeChanged(videoSize: VideoSize) = resize()
      override fun onCues(cueGroup: CueGroup) = subtitles.setCues(cueGroup.cues)
      override fun onTracksChanged(tracks: Tracks) = syncExoQuality(exo)
    })
    exo.volume = if (muted) 0f else volume.toFloat()
    exo.setPlaybackSpeed(rate.toFloat())
    val item = MediaItem.Builder().setUri(uri).apply {
      if (mime == MimeTypes.APPLICATION_M3U8 || mime == MimeTypes.APPLICATION_MPD) setMimeType(mime)
    }.build()
    if (quality > 0) applyExoQuality(exo, quality)
    if (startMs > 0) exo.setMediaItem(item, startMs) else exo.setMediaItem(item)
    exo.prepare()
    exo.play()
    prefetchCancelled = AtomicBoolean(false)
    handler.removeCallbacks(prefetchCheck)
    handler.postDelayed(prefetchCheck, 5_000L)
  }

  private fun resolvingFactory(uri: Uri, mime: String): DataSource.Factory =
    ResolvingDataSource.Factory(DefaultHttpDataSource.Factory()) { spec ->
      val url = spec.uri
      val proxy = url.scheme == "http" && url.encodedAuthority == uri.encodedAuthority &&
        url.encodedPath.orEmpty().startsWith("/s/")
      if (!proxy && !(mime == MimeTypes.APPLICATION_MPD && url.scheme == "https")) {
        throw IOException("Unexpected media origin")
      }
      spec
    }

  private fun videoHeights(exo: ExoPlayer): List<Int> = exo.currentTracks.groups
    .filter { it.type == C.TRACK_TYPE_VIDEO }
    .flatMap { group ->
      (0 until group.length).mapNotNull { index ->
        if (group.isTrackSupported(index)) group.getTrackFormat(index).height.takeIf { it > 0 } else null
      }
    }
    .distinct()
    .sorted()

  private fun videoHeight(exo: ExoPlayer): Int {
    val formatHeight = exo.videoFormat?.height ?: 0
    if (formatHeight > 0) return formatHeight
    return exo.videoSize.height.coerceAtLeast(0)
  }

  private fun clampQuality(cap: Int, heights: List<Int>): Int {
    if (cap <= 0) return 0
    if (heights.isEmpty()) return cap
    return heights.lastOrNull { it <= cap } ?: heights.first()
  }

  private fun applyExoQuality(exo: ExoPlayer, cap: Int) {
    val parameters = exo.trackSelectionParameters.buildUpon()
    if (cap > 0) parameters.setMaxVideoSize(Int.MAX_VALUE, cap)
    else parameters.clearVideoSizeConstraints()
    exo.trackSelectionParameters = parameters.build()
  }

  private fun syncExoQuality(exo: ExoPlayer) {
    val cap = quality
    if (cap <= 0) return
    val heights = videoHeights(exo)
    if (heights.isEmpty() || cap in heights) return
    val clamped = clampQuality(cap, heights)
    quality = clamped
    applyExoQuality(exo, clamped)
  }

  // TextureView normally stretches the decoded frame to its bounds. Undo
  // that stretch and scale the image uniformly around the screen centre.
  private fun resize() {
    val view = texture ?: return
    val size = player?.videoSize ?: return
    val width = view.width.toFloat()
    val height = view.height.toFloat()
    val imageWidth = size.width * size.pixelWidthHeightRatio
    val imageHeight = size.height.toFloat()
    if (width <= 0 || height <= 0 || imageWidth <= 0 || imageHeight <= 0) return
    val x = width / imageWidth
    val y = height / imageHeight
    val scale = when (zoom) {
      -1 -> x
      -2 -> y
      else -> min(x, y) + (max(x, y) - min(x, y)) * zoom / 100f
    }
    // Scale the view, not the video texture: changing the texture transform
    // can otherwise wait for another decoded frame while paused.
    view.scaleX = scale / x
    view.scaleY = scale / y
  }

  private fun zoomProgress(size: VideoSize): Int {
    if (zoom >= 0) return zoom
    val wider = size.width * size.pixelWidthHeightRatio * root.height > size.height.toFloat() * root.width
    return if ((zoom == -2) == wider) 100 else 0
  }

  private fun addShade() {
    shade = View(activity).apply {
      setBackgroundColor(Color.BLACK)
      alpha = dimming()
      root.addView(this)
    }
  }

  private fun dimming() = (1.0 - brightness.coerceAtLeast(0.05)).toFloat()

  private fun control(action: String, value: Long, reply: (JSONObject) -> Unit) {
    val exo = player
    if (exo == null) {
      controlYouTube(action, value, reply)
      return
    }
    if (exo.playerError != null && action != "status") return reply(denied())
    when (action) {
      "next", "previous" -> return reply(denied())
      "play", "pause", "toggle" -> {
        val ended = exo.playbackState == Player.STATE_ENDED
        if (action == "pause" || (action == "toggle" && exo.playWhenReady && !ended)) exo.pause()
        else {
          if (ended) exo.seekToDefaultPosition()
          exo.play()
        }
      }
      "seek", "skip" -> {
        if (!exo.isCurrentMediaItemSeekable) return reply(denied())
        val target = if (action == "skip") exo.currentPosition + value else value
        exo.seekTo(target.coerceIn(0L, exo.duration.takeIf { it > 0 } ?: Long.MAX_VALUE))
      }
    }
    reply(mediaState(exo))
  }

  private fun mediaState(exo: ExoPlayer): JSONObject {
    syncExoQuality(exo)
    val qualities = JSONArray()
    videoHeights(exo).forEach { qualities.put(it) }
    return state()
      .put("playing", exo.isPlaying).put("buffering", exo.playbackState == Player.STATE_BUFFERING)
      .put("position", exo.currentPosition.coerceAtLeast(0)).put("duration", exo.duration.coerceAtLeast(0))
      .put("seekable", exo.isCurrentMediaItemSeekable).put("ended", exo.playbackState == Player.STATE_ENDED)
      .put("rate", exo.playbackParameters.speed.toDouble())
      .put("audio", tracks?.menu(false)).put("subtitles", tracks?.menu(true))
      .put("zoomProgress", zoomProgress(exo.videoSize))
      .put("error", if (exo.playerError != null) "load" else JSONObject.NULL)
      .put("videoQualities", qualities)
      .put("videoQuality", quality)
      .put("videoHeight", videoHeight(exo))
      .put("bufferAheadMs", exo.totalBufferedDuration.coerceAtLeast(0L))
  }

  private fun state() = JSONObject().put("ok", true)
    .put("playing", false).put("buffering", !webFailed).put("position", startMs).put("duration", 0L)
    .put("seekable", false).put("ended", false).put("rate", rate).put("volume", volume).put("muted", muted)
    .put("brightness", brightness).put("zoom", zoom).put("error", if (webFailed) "load" else JSONObject.NULL)
    .put("videoQualities", JSONArray()).put("videoQuality", quality)
    .put("videoHeight", 0).put("bufferAheadMs", 0L)
    .apply {
      if (videoId.isNotEmpty()) put("videoId", videoId)
      if (title.isNotEmpty()) put("title", title)
    }

  private fun denied() = JSONObject().put("ok", false)

  private fun openYouTube(uri: Uri) {
    val view = WebView(activity)
    web = view
    view.setBackgroundColor(Color.BLACK)
    view.keepScreenOn = true
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = false
      allowFileAccess = false
      allowContentAccess = false
      setSupportZoom(false)
      // Request the desktop watch player, not the mobile app hand-off or
      // the Leanback /tv shell. Retain the installed Chromium version.
      userAgentString = userAgentString.replaceFirst(Regex("\\([^)]*\\)"), "(X11; Linux x86_64)")
        .replace(" Version/4.0", "").replace(" Mobile", "")
    }
    view.webChromeClient = WebChromeClient()
    val script = activity.assets.open("remote-player.js").bufferedReader().use { it.readText() }
    val blocker = activity.assets.open("youtube-adblock.js").bufferedReader().use { it.readText() }
    val documentStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    if (documentStart) {
      WebViewCompat.addDocumentStartJavaScript(view, blocker, YOUTUBE_ORIGINS)
      WebViewCompat.addDocumentStartJavaScript(view, script, YOUTUBE_ORIGINS)
    }
    view.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        request.isForMainFrame && !allowedPage(request.url)

      override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
        if (web !== view) return
        webPresented = false
        webFailed = !allowedPage(Uri.parse(url))
        if (webFailed) view.stopLoading()
      }

      override fun onPageCommitVisible(view: WebView, url: String) {
        if (documentStart && web === view && isYouTube(Uri.parse(url))) controlYouTube("status", 0L, {})
      }

      override fun onPageFinished(view: WebView, url: String) {
        val origin = origin(Uri.parse(url))
        if (web !== view || webFailed || origin !in YOUTUBE_ORIGINS) return
        if (!documentStart) {
          val guard = "location.origin === ${JSONObject.quote(origin)} && !window.__pkRemote"
          view.evaluateJavascript("if ($guard) { $blocker\n$script\n}", null)
        }
        controlYouTube("status", 0L, {})
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (web === view && request.isForMainFrame) webFailed = true
      }

      override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
        if (web === view && request.isForMainFrame) webFailed = true
      }

      override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        if (web === view) {
          web = null
          webFailed = true
          webPresented = false
          root.removeView(view)
          view.destroy()
        }
        return true
      }
    }
    root.addView(view)
    view.requestFocus()
    view.loadUrl(uri.toString())
  }

  private fun allowedPage(uri: Uri) = isYouTube(uri) || (uri.scheme == "https" && uri.encodedAuthority in LOGIN_HOSTS)
  private fun origin(uri: Uri) = "${uri.scheme}://${uri.encodedAuthority}"
  private fun isYouTube(uri: Uri) = origin(uri) in YOUTUBE_ORIGINS

  private fun controlYouTube(action: String, value: Long, reply: (JSONObject) -> Unit, track: String? = null) {
    if (webFailed) return reply(if (action == "status") state() else denied())
    val view = web ?: return reply(denied())
    if (action == "play") autoplay = true
    if (action == "pause") autoplay = false
    if (!isYouTube(Uri.parse(view.url.orEmpty()))) {
      return reply(if (action in MEDIA_ONLY) denied() else state())
    }
    val qualityAction = action == "quality"
    val previousQuality = quality
    if (qualityAction) quality = value.toInt().coerceIn(0, 4320)
    val config = JSONObject().put("action", action).put("value", value).put("autoplay", autoplay)
      .put("id", videoId).put("start", startMs).put("rate", rate).put("volume", volume)
      .put("muted", muted).put("zoom", zoom).put("quality", quality)
    config.put("initialAudio", initialAudio)
    if (track != null) config.put("trackId", track)
    view.evaluateJavascript("window.__pkRemote && window.__pkRemote($config)") { raw ->
      if (web !== view || webFailed) {
        if (qualityAction && web === view) quality = previousQuality
        return@evaluateJavascript reply(if (webFailed) state() else denied())
      }
      val result = try { JSONObject(raw ?: "null") } catch (_: JSONException) { null }
      if (result == null) {
        if (qualityAction) quality = previousQuality
        // Navigation or a consent page. Keep the requested settings for the
        // watch document, but don't claim to have controlled a missing video.
        reply(if (action in MEDIA_ONLY) denied() else state())
        return@evaluateJavascript
      }
      webPresented = result.optBoolean("presented")
      if (result.optBoolean("started")) {
        startMs = 0
        initialAudio = null
      }
      if (!result.optBoolean("ok")) {
        if (qualityAction) quality = previousQuality
        return@evaluateJavascript reply(denied())
      }
      if (action == "toggle") autoplay = result.optBoolean("autoplay")
      val id = result.optString("videoId", "")
      if (VIDEO_ID.matches(id)) {
        if (id != videoId) title = ""
        videoId = id
        result.optString("title", "").takeIf { it.isNotBlank() }?.let { title = it.take(512) }
      }
      val replyState = state().put("playing", result.optBoolean("playing")).put("buffering", result.optBoolean("buffering"))
        .put("position", result.optLong("position", startMs)).put("duration", result.optLong("duration"))
        .put("seekable", result.optBoolean("seekable")).put("ended", result.optBoolean("ended"))
        .put("zoomProgress", result.optInt("zoomProgress", 0))
        .put("audio", result.optJSONObject("audio"))
        .put("subtitles", result.optJSONObject("subtitles"))
        .put("volume", result.optDouble("volume").takeIf { it in 0.0..1.0 } ?: volume)
        .put("muted", result.optBoolean("muted", muted))
        .put("rate", result.optDouble("rate").takeIf { it in 0.5..2.0 } ?: rate)
        .put("error", if (result.optBoolean("failed")) "load" else JSONObject.NULL)
      if (result.has("videoQualities") && !result.isNull("videoQualities")) {
        val rawQualities = result.optJSONArray("videoQualities")
        if (rawQualities != null) {
          val heights = sortedSetOf<Int>()
          for (i in 0 until rawQualities.length()) {
            val height = rawQualities.optInt(i, 0)
            if (height > 0) heights.add(height)
          }
          val array = JSONArray()
          heights.forEach { array.put(it) }
          replyState.put("videoQualities", array)
        }
      }
      if (result.has("videoQuality") && !result.isNull("videoQuality")) {
        val selected = result.optInt("videoQuality", -1)
        if (selected in 0..4320) {
          quality = selected
          replyState.put("videoQuality", selected)
        }
      }
      if (result.has("videoHeight") && !result.isNull("videoHeight")) {
        val height = result.optInt("videoHeight", -1)
        if (height >= 0) replyState.put("videoHeight", height)
      }
      if (result.has("bufferAheadMs") && !result.isNull("bufferAheadMs")) {
        val ahead = result.optLong("bufferAheadMs", -1L)
        if (ahead >= 0L) replyState.put("bufferAheadMs", ahead)
      }
      reply(replyState)
    }
  }

  private fun maybeStartPrefetch(exo: ExoPlayer) {
    if (prefetchCancelled.get() || prefetchMinutes <= 0 || cacheMb <= 0) return
    if (prefetchThread != null || exo.playerError != null) return
    val uri = currentUri ?: return
    if (uri.scheme != "http" || !PROXY_PATH.matches(uri.encodedPath.orEmpty())) return
    val mime = currentMime
    if (mime.contains("mpegurl") || mime.contains("dash+xml")) return
    if (exo.isCurrentMediaItemLive) return
    if (exo.duration <= 0) return
    if (exo.currentPosition < prefetchMinutes * 60_000L) return
    val url = uri.toString()
    if (prefetchKey == url) return
    val cache = StreamCache.get(activity, cacheMb) ?: return
    startPrefetch(cache, url, uri, mime)
  }

  private fun startPrefetch(cache: SimpleCache, url: String, uri: Uri, mime: String) {
    prefetchKey = url
    val cancelled = prefetchCancelled
    prefetchThread = Thread({
      try {
        val upstream = resolvingFactory(uri, mime)
        val dataSource = CacheDataSource.Factory()
          .setCache(cache)
          .setUpstreamDataSourceFactory(upstream)
          .createDataSource() as CacheDataSource
        val spec = DataSpec.Builder()
          .setUri(Uri.parse(url))
          .setLength(C.LENGTH_UNSET.toLong())
          .build()
        val writer = CacheWriter(dataSource, spec, ByteArray(512 * 1024), null)
        if (!cancelled.get()) {
          activeWriter.set(writer)
          try {
            while (!cancelled.get() && !Thread.currentThread().isInterrupted) {
              try {
                writer.cache()
                break
              } catch (_: IOException) {
                if (cancelled.get()) break
                Thread.sleep(2_000L)
              }
            }
          } finally {
            activeWriter.compareAndSet(writer, null)
          }
        }
      } catch (_: Exception) {
        // A closed player or an interrupted read simply ends the prefetch.
      }
    }, "pk-tv-prefetch").apply { isDaemon = true; start() }
  }

  private fun cancelPrefetch() {
    prefetchCancelled.set(true)
    runCatching { activeWriter.getAndSet(null)?.cancel() }
    prefetchThread?.interrupt()
    prefetchThread = null
    prefetchKey = ""
  }

  private fun optionalInt(message: JSONObject, key: String, min: Int, max: Int, default: Int): Int {
    if (!message.has(key) || message.isNull(key)) return default
    val number = message.optDouble(key, Double.NaN)
    if (!number.isFinite() || number % 1.0 != 0.0) return default
    return number.coerceIn(min.toDouble(), max.toDouble()).toInt()
  }

  fun key(code: Int): Boolean {
    if (player == null && web == null) return false
    if (web != null && !webPresented && (code == KeyEvent.KEYCODE_DPAD_CENTER ||
      code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT)) return false
    val action = when (code) {
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_DPAD_CENTER -> "toggle"
      KeyEvent.KEYCODE_MEDIA_PLAY -> "play"
      KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause"
      KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
      KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "skip"
      KeyEvent.KEYCODE_MEDIA_PREVIOUS -> if (web != null) "previous" else return false
      KeyEvent.KEYCODE_MEDIA_NEXT -> if (web != null) "next" else return false
      else -> return false
    }
    val back = code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_MEDIA_REWIND
    control(action, if (back) -10_000L else 10_000L) {}
    return true
  }

  fun release() {
    handler.removeCallbacks(prefetchCheck)
    cancelPrefetch()
    currentUri = null
    currentMime = ""
    player?.release()
    player = null
    tracks = null
    captions?.let { root.removeView(it) }
    captions = null
    texture?.let { root.removeView(it) }
    texture = null
    shade?.let { root.removeView(it) }
    shade = null
    val view = web
    web = null
    webFailed = false
    webPresented = false
    if (view != null) {
      view.stopLoading()
      root.removeView(view)
      view.destroy()
    }
  }

  private companion object {
    val VIDEO_ID = Regex("[a-zA-Z0-9_-]{11}")
    val LIST_ID = Regex("[a-zA-Z0-9_-]{0,256}")
    val PROXY_PATH = Regex("/s/[a-zA-Z0-9_-]+(?:/manifest\\.mpd)?")
    val YOUTUBE_ORIGINS = setOf("https://www.youtube.com", "https://youtube.com", "https://m.youtube.com")
    val LOGIN_HOSTS = setOf("accounts.google.com", "accounts.youtube.com", "consent.google.com", "consent.youtube.com")
    val AUDIO_ID = Regex("[a-zA-Z]{2,3}(?:[-_][\\w-]+)?(?:\\.\\d+)?")
    val MEDIA_ONLY = setOf("seek", "skip", "toggle", "next", "previous", "audio", "subtitles", "quality")
  }
}
