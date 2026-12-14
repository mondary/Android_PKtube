package expo.modules.pkweb

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * Casting without the Google Cast SDK: PKTube finds the receivers itself
 * (mDNS for Cast receivers, SSDP for DIAL televisions), speaks CASTV2 to them
 * and drives YouTube through its Lounge protocol.
 *
 * Two receivers exist on a Cast device: the Default Media Receiver
 * (`CC1AD845`) plays the streams of PK Vidéocaster, YouTube's own receiver
 * (`233637DE`) plays videos, Shorts and lives. A DIAL-only television (VIDAA,
 * Tizen, webOS) gets YouTube through DIAL. No other app is involved.
 */
object PKCast {
  const val supported = true

  private const val TAG = "PKCast"
  private const val CONNECT_TIMEOUT_MS = 5_000
  private val YOUTUBE_APPS = CastReceiver.YOUTUBE_APPS

  private val workers: ScheduledExecutorService = Executors.newScheduledThreadPool(2)
  private val main = Handler(Looper.getMainLooper())
  private var discovery: CastDiscovery? = null
  // A phone that turns its screen off drops Wi-Fi, which would end the session.
  private var wifiLock: android.net.wifi.WifiManager.WifiLock? = null

  // The live session.
  private val appContextRef = java.util.concurrent.atomic.AtomicReference<Context?>()

  @Volatile private var receiver: CastReceiver? = null
  @Volatile private var dial: DialClient? = null
  @Volatile private var device: CastDevice? = null
  @Volatile private var app: CastApp? = null
  @Volatile private var loungeScreenId: String? = null
  private val lounge = YouTubeLounge()

  @Volatile private var mode: String = ""
  @Volatile private var title: String = ""
  @Volatile private var videoId: String = ""
  @Volatile private var dispatched: Boolean = false
  @Volatile private var playing: Boolean = false
  @Volatile private var lastError: String = ""
  @Volatile private var mediaStatus: JSONObject? = null
  @Volatile private var mediaStatusAt: Long = 0L
  @Volatile private var volume: Pair<Double, Boolean>? = null
  @Volatile private var nowPlaying: YouTubeLounge.NowPlaying? = null
  @Volatile private var nowPlayingAt: Long = 0L
  private var mediaHandler: AppMessageHandler? = null
  @Volatile private var polling = false
  // One polling task per session; a new cast cancels the previous one instead
  // of letting idle tasks pile up every two seconds.
  @Volatile private var pollTask: java.util.concurrent.ScheduledFuture<*>? = null

  private fun context(appContext: expo.modules.kotlin.AppContext): Context {
    val resolved = appContext.reactContext?.applicationContext
      ?: throw IllegalStateException("Application context is unavailable")
    appContextRef.set(resolved)
    return resolved
  }

  /** Holds Wi-Fi up while a receiver plays; the lock goes away with the session. */
  private fun holdWifi() {
    if (wifiLock?.isHeld == true) return
    val context = appContextRef.get() ?: return
    wifiLock = runCatching {
      (context.getSystemService(Context.WIFI_SERVICE) as? android.net.wifi.WifiManager)
        ?.createWifiLock(android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pktube-cast")
        ?.apply { setReferenceCounted(false); acquire() }
    }.getOrNull()
  }

  private fun releaseWifi() {
    wifiLock?.let { if (it.isHeld) it.release() }
    wifiLock = null
  }

  private fun discovery(context: Context): CastDiscovery =
    discovery ?: CastDiscovery(context.applicationContext).also { discovery = it }

  fun devices(appContext: expo.modules.kotlin.AppContext): List<Map<String, Any>> {
    val context = context(appContext)
    return main.sync<List<Map<String, Any>>> { discovery(context).devices().map { it.toMap() } }
  }

  fun scan(appContext: expo.modules.kotlin.AppContext, start: Boolean) {
    val context = context(appContext)
    main.post {
      val service = discovery(context)
      if (start) service.start() else service.stop()
    }
  }

  private fun <T> Handler.sync(block: () -> T): T {
    if (Looper.myLooper() == Looper.getMainLooper()) return block()
    val holder = java.util.concurrent.atomic.AtomicReference<T?>()
    val latch = java.util.concurrent.CountDownLatch(1)
    post { runCatching { holder.set(block()) }; latch.countDown() }
    latch.await(3, TimeUnit.SECONDS)
    @Suppress("UNCHECKED_CAST")
    return holder.get() as T
  }

  fun status(): Map<String, Any> {
    val current = device
    val connected = current != null && (mode == "dial" || receiver?.isConnected == true)
    val media = mediaStatus
    val hasMedia = mode == "media" && media != null
    val mediaEntry = media?.optJSONArray("status")?.optJSONObject(0)
    val playerState = mediaEntry?.optString("playerState").orEmpty()
    val buffering = playerState == "BUFFERING"
    val loaded = when (mode) {
      "youtube", "dial" -> dispatched
      "media" -> hasMedia
      else -> false
    }
    val isPlaying = if (hasMedia) playerState == "PLAYING" else (mode == "youtube" || mode == "dial") && playing
    val positionMs = if (hasMedia) {
      val base = (mediaEntry?.optDouble("currentTime", 0.0) ?: 0.0) * 1000.0
      val elapsed = if (playerState == "PLAYING") System.currentTimeMillis() - mediaStatusAt else 0L
      (base + elapsed).toLong()
    } else if (nowPlaying != null) {
      val elapsed = if (isPlaying) System.currentTimeMillis() - nowPlayingAt else 0L
      ((nowPlaying!!.currentTime * 1000.0).toLong() + elapsed)
    } else 0L
    val durationMs = if (hasMedia) ((mediaEntry?.optJSONObject("media")?.optDouble("duration", 0.0) ?: 0.0) * 1000.0).toLong()
    else ((nowPlaying?.duration ?: 0.0) * 1000.0).toLong()
    // What the receiver says it can do, rather than what we hope it can.
    val seekable = if (hasMedia) CastReceiver.supports(media, CastReceiver.COMMAND_SEEK)
    else (mode == "youtube" || mode == "dial") && dispatched && durationMs > 0L
    val rateSupported = hasMedia && CastReceiver.supports(media, CastReceiver.COMMAND_PLAYBACK_RATE)
    return mapOf(
      "connected" to connected,
      "mode" to (if (mode == "dial") "youtube" else mode),
      "loaded" to loaded,
      "buffering" to buffering,
      "device" to (current?.name ?: ""),
      "deviceId" to (current?.id ?: ""),
      "title" to (mediaEntry?.optJSONObject("media")?.optJSONObject("metadata")?.optString("title")?.ifBlank { null } ?: title),
      "url" to (mediaEntry?.optJSONObject("media")?.optString("contentId") ?: ""),
      "videoId" to videoId,
      "error" to lastError,
      "playing" to isPlaying,
      "position" to positionMs,
      "duration" to durationMs,
      "seekable" to seekable,
      "rateSupported" to rateSupported,
      "rate" to (mediaEntry?.optDouble("playbackRate", 1.0) ?: 1.0),
      "volume" to (volume?.first ?: mediaEntry?.optJSONObject("volume")?.optDouble("level", 1.0) ?: 1.0),
      "muted" to (volume?.second ?: mediaEntry?.optJSONObject("volume")?.optBoolean("muted", false) ?: false),
      "volumeSupported" to true,
      "muteSupported" to true,
    )
  }

  private fun clearSession() {
    releaseWifi()
    polling = false
    pollTask?.cancel(false)
    pollTask = null
    mediaHandler?.let { handler -> receiver?.removeAppMessageHandler(CastProto.MEDIA_NS, handler) }
    mediaHandler = null
    receiver?.close()
    receiver = null
    dial = null
    device = null
    app = null
    loungeScreenId = null
    lounge.reset()
    mode = ""
    title = ""
    videoId = ""
    dispatched = false
    playing = false
    mediaStatus = null
    nowPlaying = null
    volume = null
    // lastError is kept until the next attempt: the app reads it from status().
  }

  private fun fail(error: String): Map<String, Any> {
    lastError = error
    clearSession()
    return mapOf("started" to false, "reason" to "failed", "error" to error)
  }

  fun disconnect() {
    val currentReceiver = receiver
    val currentApp = app
    val currentDial = dial
    main.sync<Unit> { clearSession() }
    workers.execute {
      currentApp?.let { currentReceiver?.stopApp(it) }
      currentReceiver?.close()
      currentDial?.stop()
    }
  }

  fun control(action: String, value: Double): Boolean {
    when (action) {
      "disconnect" -> {
        disconnect()
        return true
      }
      "volume", "mute" -> {
        val level = if (action == "volume") value.coerceIn(0.0, 1.0) else volume?.first ?: 1.0
        val muted = if (action == "mute") value > 0.5 else volume?.second ?: false
        volume = level to muted
        val currentReceiver = receiver
        val screenId = loungeScreenId
        val currentMode = mode
        workers.execute {
          if (currentReceiver?.isConnected == true) currentReceiver.setVolume(level, muted)
          else if (screenId != null) lounge.sendCommand(screenId, "setVolume", mapOf("volume" to (level * 100).toInt().toString()))
        }
        return currentReceiver != null || (currentMode == "dial" && loungeScreenId != null)
      }
    }
    val screenId = loungeScreenId
    if (mode == "youtube" || mode == "dial") {
      if (screenId == null) return false
      when (action) {
        "play" -> { playing = true; workers.execute { lounge.sendCommand(screenId, "play") } }
        "pause" -> { playing = false; workers.execute { lounge.sendCommand(screenId, "pause") } }
        "seek" -> {
          val seconds = (value / 1000.0).coerceAtLeast(0.0).toInt().toString()
          workers.execute { lounge.sendCommand(screenId, "seekTo", mapOf("newTime" to seconds)) }
          nowPlayingAt = System.currentTimeMillis()
          nowPlaying = nowPlaying?.let { YouTubeLounge.NowPlaying(seconds.toDouble(), it.duration) }
        }
        "stop" -> disconnect()
        else -> return false
      }
      return true
    }
    if (mode == "media") {
      val currentReceiver = receiver
      val transportId = app?.transportId ?: return false
      val sessionId = mediaStatus?.optJSONArray("status")?.optJSONObject(0)?.optInt("mediaSessionId", 0) ?: 0
      val id = nextId()
      val payload = when (action) {
        "play" -> CastProto.json("PLAY", id, "mediaSessionId" to sessionId)
        "pause" -> CastProto.json("PAUSE", id, "mediaSessionId" to sessionId)
        "seek" -> CastProto.json("SEEK", id, "mediaSessionId" to sessionId, "currentTime" to value / 1000.0, "resumeState" to "PLAYBACK_START")
        "rate" -> {
          if (value !in 0.5..2.0 || !CastReceiver.supports(mediaStatus, CastReceiver.COMMAND_PLAYBACK_RATE)) return false
          CastProto.json("SET_PLAYBACK_RATE", id, "mediaSessionId" to sessionId, "playbackRate" to value)
        }
        "stop" -> CastProto.json("STOP_MEDIA", id, "mediaSessionId" to sessionId)
        else -> return false
      }
      workers.execute { currentReceiver?.sendMessage(CastProto.MEDIA_NS, payload, transportId) }
      return true
    }
    return false
  }

  private val idCounter = java.util.concurrent.atomic.AtomicInteger(100)

  private fun nextId(): Int = idCounter.incrementAndGet()

  /**
   * Sends a PK Vidéocaster stream to the Default Media Receiver of [deviceId].
   * A source that wants its page's Referer, user agent or cookies is served
   * through [CastProxy]: the receiver never sends those by itself, and HLS
   * also needs CORS there.
   */
  fun cast(
    context: Context,
    deviceId: String,
    url: String,
    title: String,
    positionMs: Double,
    rate: Double,
    referer: String,
    userAgent: String,
    cookies: String,
  ): Map<String, Any> {
    if (mimeType(url) == null) return mapOf("started" to false, "reason" to "unsupported")
    val target = main.sync { discovery(context).devices().firstOrNull { it.id == deviceId } }
      ?: return fail("nodevice")
    if (!target.supportsCast) return fail("nocast")
    disconnect()
    main.sync<Unit> { clearSession() }
    lastError = ""
    val created = CastReceiver(CastDeviceInfo(target.id, target.name, target.host, target.castPort ?: 8009, target.modelName))
    receiver = created
    device = target
    mode = "media"
    this.title = title
    holdWifi()
    val published = if (referer.isNotBlank() || cookies.isNotBlank() || userAgent.isNotBlank()) {
      CastProxy.publish(url, referer, userAgent, cookies, preferIpv6 = target.host is java.net.Inet6Address)
    } else url
    val mime = mimeType(url) ?: "video/mp4"
    return try {
      if (!created.connect(CONNECT_TIMEOUT_MS)) return fail("connect")
      val launched = created.launch(CastReceiver.DEFAULT_MEDIA_APP_ID) ?: return fail("launch")
      app = launched
      listenForMedia(created)
      listenForReceiver(created)
      created.onDisconnected = { if (device === target && mode == "media") main.sync<Unit> { clearSession() } }
      val media = JSONObject()
        .put("contentId", published)
        .put("contentType", mime)
        .put("streamType", "BUFFERED")
        .put("metadata", JSONObject().put("metadataType", 0).put("title", title))
      val load = JSONObject()
        .put("type", "LOAD")
        .put("autoplay", true)
        .put("currentTime", positionMs.coerceAtLeast(0.0) / 1000.0)
        .put("playbackRate", rate.coerceIn(0.5, 2.0))
        .put("media", media)
      created.sendMessage(CastProto.MEDIA_NS, load.toString(), launched.transportId)
      // The first answer to a LOAD quotes the request and still says IDLE: the
      // receiver then buffers and plays, or reports its reason for giving up.
      if (!awaitPlayback(created, launched)) return fail("load")
      startMediaPolling(created, launched)
      mapOf("started" to true, "reason" to "connected")
    } catch (error: Exception) {
      Log.w(TAG, "cast failed", error)
      fail("load")
    }
  }

  /** Watches the media status of a fresh LOAD until it plays, buffers or gives up. */
  private fun awaitPlayback(created: CastReceiver, launched: CastApp, timeoutMs: Long = 25_000): Boolean {
    val deadline = System.currentTimeMillis() + timeoutMs
    var entry: JSONObject? = null
    while (System.currentTimeMillis() < deadline) {
      val status = created.request(CastProto.MEDIA_NS, """{"type":"GET_STATUS"}""", launched.transportId, 4_000) { json, _ ->
        json.optString("type") == "MEDIA_STATUS"
      }?.let { JSONObject(it.payload) }
      entry = status?.optJSONArray("status")?.optJSONObject(0) ?: entry
      if (status != null) {
        mediaStatus = status
        mediaStatusAt = System.currentTimeMillis()
      }
      when (entry?.optString("playerState")) {
        "PLAYING", "PAUSED" -> return true
        "BUFFERING" -> return true
        "IDLE" -> {
          val reason = entry.optString("idleReason")
          if (reason.equals("ERROR", true) || reason.equals("CANCELLED", true) || reason.equals("INTERRUPTED", true)) {
            return false
          }
          // A fresh session still reports IDLE until the first segment arrives.
          if (entry.optString("media", "").contains("contentId") && reason.isNotBlank()) return false
        }
      }
      Thread.sleep(700)
    }
    // No answer at all is a receiver that never took the LOAD.
    val state = entry?.optString("playerState").orEmpty()
    return entry != null && (state == "PLAYING" || state == "BUFFERING" || state == "PAUSED" ||
      (state == "IDLE" && entry.optString("idleReason").isBlank()))
  }

  private fun listenForReceiver(created: CastReceiver) {
    created.onReceiverStatus = { status ->
      val apps = CastReceiver.appsOf(status)
      volume = CastReceiver.volumeOf(status) ?: volume
      val transportId = app?.transportId
      if (transportId != null && apps.none { it.transportId == transportId }) {
        // Stopped from the television itself.
        main.sync<Unit> { if (receiver === created) clearSession() }
      }
    }
  }

  private fun listenForMedia(created: CastReceiver) {
    val handler: AppMessageHandler = { json, _ ->
      if (json?.optString("type") == "MEDIA_STATUS") {
        mediaStatus = json
        mediaStatusAt = System.currentTimeMillis()
        val mediaVolume = json.optJSONObject("volume")
        if (mediaVolume != null) {
          volume = mediaVolume.optDouble("level", 1.0) to mediaVolume.optBoolean("muted", false)
        }
        true
      } else false
    }
    mediaHandler = handler
    created.onAppMessage(CastProto.MEDIA_NS, handler)
  }

  private fun startMediaPolling(created: CastReceiver, launched: CastApp) {
    polling = true
    pollTask?.cancel(false)
    pollTask = workers.scheduleWithFixedDelay({
      if (!polling || receiver !== created || !created.isConnected) return@scheduleWithFixedDelay
      runCatching {
        created.request(CastProto.MEDIA_NS, """{"type":"GET_STATUS"}""", launched.transportId, 4_000) { json, _ ->
          json.optString("type") == "MEDIA_STATUS"
        }?.let { reply ->
          val json = JSONObject(reply.payload)
          mediaStatus = json
          mediaStatusAt = System.currentTimeMillis()
        }
      }
    }, 1, 2, TimeUnit.SECONDS)
  }

  /**
   * Sends a YouTube video to [deviceId]: YouTube's own receiver over CASTV2,
   * or the YouTube application over DIAL on a television without Cast.
   */
  fun castYouTube(
    context: Context,
    deviceId: String,
    videoId: String,
    title: String,
    positionSec: Double,
    listId: String,
  ): Map<String, Any> {
    val cleanId = videoId.trim()
    if (!YouTubeLounge.isValidVideoId(cleanId)) return mapOf("started" to false, "reason" to "unsupported")
    val target = main.sync { discovery(context).devices().firstOrNull { it.id == deviceId } }
      ?: return fail("nodevice")
    disconnect()
    main.sync<Unit> { clearSession() }
    lastError = ""
    this.videoId = cleanId
    this.title = title
    return try {
      if (target.supportsCast) {
        castYouTubeOverCast(target, cleanId, positionSec, listId)
      } else if (target.supportsDial) {
        castYouTubeOverDial(target, cleanId, positionSec, listId)
      } else {
        fail("nodevice")
      }
    } catch (error: Exception) {
      Log.w(TAG, "castYouTube failed", error)
      fail("launch")
    }
  }

  private fun castYouTubeOverCast(target: CastDevice, videoId: String, positionSec: Double, listId: String): Map<String, Any> {
    val created = CastReceiver(CastDeviceInfo(target.id, target.name, target.host, target.castPort ?: 8009, target.modelName))
    receiver = created
    device = target
    mode = "youtube"
    holdWifi()
    if (!created.connect(CONNECT_TIMEOUT_MS)) return fail("connect")
    val launched = created.launch(CastReceiver.YOUTUBE_APP_ID) ?: return fail("launch")
    app = launched
    listenForReceiver(created)
    created.onDisconnected = { if (device === target) main.sync<Unit> { clearSession() } }
    val screenId = awaitScreenId(created, launched) ?: return fail("screen")
    if (!lounge.playVideo(screenId, videoId, positionSec, listId)) return fail("lounge")
    loungeScreenId = screenId
    dispatched = true
    playing = true
    listenForMedia(created)
    startMediaPolling(created, launched)
    // YouTube's app answers the media namespace unevenly; its Lounge session is
    // the reliable source of position and duration.
    startLoungePolling()
    return mapOf("started" to true, "reason" to "connected")
  }

  private fun awaitScreenId(created: CastReceiver, launched: CastApp): String? {
    val screen = arrayOfNulls<String>(1)
    val latch = java.util.concurrent.CountDownLatch(1)
    val handler: AppMessageHandler = { json, _ ->
      val id = json?.optJSONObject("data")?.optString("screenId")?.takeIf { it.isNotBlank() }
        ?: YouTubeLounge.parseScreenId("")
      if (json?.optString("type") == "mdxSessionStatus" && id != null) {
        screen[0] = id
        latch.countDown()
        true
      } else false
    }
    created.onAppMessage(CastReceiver.YOUTUBE_MDX_NAMESPACE, handler)
    // A receiver that was just launched answers the screen id a beat after the
    // application appears: the question is asked again until it comes.
    val deadline = System.currentTimeMillis() + 15_000
    try {
      while (screen[0] == null && System.currentTimeMillis() < deadline && created.isConnected) {
        created.sendMessage(CastReceiver.YOUTUBE_MDX_NAMESPACE, """{"type":"getMdxSessionStatus"}""", launched.transportId)
        latch.await(1_500, TimeUnit.MILLISECONDS)
      }
    } finally {
      created.removeAppMessageHandler(CastReceiver.YOUTUBE_MDX_NAMESPACE, handler)
    }
    return screen[0]
  }

  private fun castYouTubeOverDial(target: CastDevice, videoId: String, positionSec: Double, listId: String): Map<String, Any> {
    val client = DialClient(target.dialAppsUrl ?: return fail("dial"))
    if (!client.hasYouTube()) return fail("dial")
    dial = client
    device = target
    mode = "dial"
    holdWifi()
    var screenId = client.state()?.screenId
    if (screenId == null) {
      if (!client.launch()) return fail("launch")
      val deadline = System.currentTimeMillis() + 25_000
      while (screenId == null && System.currentTimeMillis() < deadline) {
        Thread.sleep(1_000)
        screenId = runCatching { client.state()?.screenId }.getOrNull()
      }
    }
    if (screenId == null) return fail("screen")
    if (!lounge.playVideo(screenId, videoId, positionSec, listId)) return fail("lounge")
    loungeScreenId = screenId
    dispatched = true
    playing = true
    startLoungePolling()
    return mapOf("started" to true, "reason" to "connected")
  }

  /** A DIAL television reports nothing by itself: YouTube's Lounge does, on each rebind. */
  private fun startLoungePolling() {
    polling = true
    pollTask?.cancel(false)
    val target = device
    pollTask = workers.scheduleWithFixedDelay({
      val screenId = loungeScreenId
      if (!polling || (mode != "dial" && mode != "youtube") || device !== target || screenId == null) return@scheduleWithFixedDelay
      val state = runCatching { lounge.nowPlaying(screenId) }.getOrNull() ?: return@scheduleWithFixedDelay
      nowPlaying = state
      nowPlayingAt = System.currentTimeMillis()
    }, 2, 3, TimeUnit.SECONDS)
  }

  private fun mimeType(url: String): String? {
    val path = url.substringBefore('#').substringBefore('?').lowercase()
    return when {
      path.endsWith(".m3u8") -> "application/x-mpegURL"
      path.endsWith(".mpd") -> "application/dash+xml"
      path.endsWith(".mp4") || path.endsWith(".m4v") -> "video/mp4"
      path.endsWith(".webm") -> "video/webm"
      path.endsWith(".mkv") -> "video/x-matroska"
      path.endsWith(".mp3") -> "audio/mpeg"
      path.endsWith(".m4a") || path.endsWith(".aac") -> "audio/mp4"
      else -> null
    }
  }
}
