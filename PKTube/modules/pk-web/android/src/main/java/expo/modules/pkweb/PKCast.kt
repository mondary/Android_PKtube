package expo.modules.pkweb

import android.content.Context
import android.net.wifi.WifiManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.asCoroutineDispatcher
import org.json.JSONObject

/** Discovery belongs to the picker. A session instead lives until the receiver or user stops it. */
object PKCast {
  const val supported = true
  // Speeds offered where the receiver does not list its own.
  private val RATES = listOf(0.5, 1.0, 1.25, 1.5, 1.75, 2.0)
  // One ordered queue for launch, remote commands and teardown. In particular a brief 2× hold
  // must never overtake the command that restores the previous speed.
  private val worker = Executors.newSingleThreadScheduledExecutor()
  internal val dispatcher = worker.asCoroutineDispatcher()
  @Volatile private var discovery: CastDiscovery? = null
  private var active: Session? = null
  private var lastError = ""

  fun devices(): List<Map<String, Any>> = discovery?.devices()?.map { it.toMap() }.orEmpty()

  fun scan(context: Context, start: Boolean) {
    if (!start) discovery?.stop()
    else (discovery ?: CastDiscovery(context.applicationContext).also { discovery = it }).start()
  }

  private fun find(id: String): CastDevice? = when {
    id.startsWith("ip:") -> CastDiscovery.manual(id.removePrefix("ip:"))
    active?.id == id -> active?.target
    else -> discovery?.device(id)
  }

  fun status(): Map<String, Any> = active?.status() ?: mapOf("connected" to false, "error" to lastError)

  private fun failed(error: String): Map<String, Any> {
    lastError = error
    return mapOf("started" to false, "reason" to if (error == "unsupported") "unsupported" else "failed", "error" to error)
  }

  private fun end(session: Session, stop: Boolean, error: String = "") {
    if (active !== session) return
    active = null
    lastError = error
    session.close(stop)
  }

  private inline fun launch(context: Context, session: Session, connect: () -> String?): Map<String, Any> {
    active?.let { end(it, stop = it.id != session.id || it.youtube != session.youtube) }
    lastError = ""
    val error = try { connect() } catch (_: Exception) { if (session.youtube) "lounge" else "load" }
    if (error != null) {
      session.close(false)
      return failed(error)
    }
    active = session
    session.watch(context)
    return mapOf("started" to true, "reason" to "connected")
  }

  private fun castToBox(
    context: Context, deviceId: String, title: String, videoId: String = "", url: String = "", tracks: CastTracks = CastTracks(),
    makeRequest: (CastDevice) -> JSONObject?,
  ): Map<String, Any> {
    val id = "tv:" + deviceId.removePrefix("tv:").substringBefore(':')
    val device = CastDiscovery.manual(id.removePrefix("tv:")) ?: return failed("nodevice")
    val target = discovery?.device(id) ?: device.copy(name = "PKTube TV", pkTv = true, castPort = null)
    val existing = active?.takeIf { it.id == id && it.link != null }
    // A source change reuses the authenticated socket and the receiver's image settings.
    if (existing != null) {
      CastProxy.stop()
      val request = makeRequest(target)
      if (request == null || !runCatching { existing.link?.exchange(request) == true }.getOrDefault(false)) {
        end(existing, false, "load")
        return failed("load")
      }
      existing.title = title
      existing.videoId = videoId
      existing.url = url
      existing.tracks = tracks
      existing.resetPlayback()
      return mapOf("started" to true, "reason" to "connected")
    }
    val session = Session(id, target, title, url = url, videoId = videoId, tracks = tracks)
    return launch(context, session) {
      val link = try { PKTubeLink.connect(target.host, deviceId.substringAfterLast(':')) }
        catch (_: java.io.IOException) { return@launch "connect" } ?: return@launch "pairing"
      session.link = link
      val request = makeRequest(target) ?: return@launch "load"
      if (link.exchange(request)) null else "load"
    }
  }

  fun cast(
    context: Context, deviceId: String, url: String, title: String, positionMs: Double,
    rate: Double, referer: String, userAgent: String, cookies: String,
    bufferMinutes: Int = 5, cacheMb: Int = 0, prefetchMinutes: Int = 10,
  ): Map<String, Any> {
    val mime = mimeType(url) ?: return failed("unsupported")
    if (deviceId.startsWith("tv:")) return castToBox(context, deviceId, title, url = url) { target ->
      val stream = CastProxy.publish(url, referer, userAgent, cookies, target.host, privateStream = true)
      if (stream == url) return@castToBox null
      JSONObject().put("action", "load").put("url", stream).put("mime", mime)
        .put("title", title.take(400)).put("position", positionMs.toLong().coerceAtLeast(0)).put("rate", rate.coerceIn(0.5, 2.0))
        .put("quality", 0).put("bufferMinutes", bufferMinutes.coerceIn(1, 30))
        .put("cacheMb", cacheMb.coerceIn(0, 8192)).put("prefetchMinutes", prefetchMinutes.coerceIn(0, 120))
    }
    val target = find(deviceId) ?: return failed("nodevice")
    if (target.castPort == null && target.dlna == null) return failed("nocast")
    val session = Session(deviceId, target, title, url = url)
    return launch(context, session) {
      val stream = if (referer.isNotBlank() || userAgent.isNotBlank() || cookies.isNotBlank() || mime.contains("mpegurl", true)) {
        CastProxy.publish(url, referer, userAgent, cookies, target.host)
      } else url
      val position = positionMs.toLong().coerceAtLeast(0)
      var error: String? = "nocast"
      if (target.castPort != null) {
        error = session.connectCast(CastReceiver.DEFAULT_MEDIA_APP_ID)
        if (error == null && !session.loadMedia(stream, mime, position, rate)) error = "load"
      }
      if (error != null && target.dlna != null) {
        session.closeCast(false)
        val renderer = DlnaClient(target.dlna)
        session.renderer = renderer
        error = if (renderer.load(stream, mime, title, position)) null else "load"
      }
      error
    }
  }

  fun castYouTube(
    context: Context, deviceId: String, videoId: String, title: String, positionSec: Double, listId: String, audioJson: String,
  ): Map<String, Any> {
    val cleanId = videoId.trim()
    if (!YouTubeLounge.isValidVideoId(cleanId)) return failed("unsupported")
    val tracks = CastTracks(cleanId, JSONObject(audioJson))
    if (deviceId.startsWith("tv:")) return castToBox(context, deviceId, title, videoId = cleanId, tracks = tracks) {
      JSONObject().put("action", "load").put("videoId", cleanId).put("listId", listId)
        .put("audioTrackId", tracks.preferredId())
        .put("title", title.take(400)).put("position", (positionSec * 1000).toLong().coerceAtLeast(0)).put("rate", 1.0)
    }
    val current = active
    if (current != null && current.id == deviceId && current.youtube) {
      val sent = runCatching { current.lounge?.playVideo(null, cleanId, positionSec, listId) == true }.getOrDefault(false)
      if (!sent) return failed("lounge")
      current.title = title
      current.videoId = cleanId
      current.tracks = tracks
      current.resetPlayback()
      return mapOf("started" to true, "reason" to "connected")
    }
    val byCode = deviceId.startsWith("code:")
    val target = if (byCode) null else find(deviceId) ?: return failed("nodevice")
    if (target != null && target.castPort == null && target.dialAppsUrl == null) return failed("dial")
    // The short-lived TV code never leaves the pairing exchange in a status or a log.
    val session = Session(if (byCode) "paired" else deviceId, target, title, videoId = cleanId, tracks = tracks)
    return launch(context, session) {
      val lounge = YouTubeLounge()
      session.lounge = lounge
      var screenId: String? = null
      if (byCode) {
        session.name = lounge.pair(deviceId.removePrefix("code:"))?.ifBlank { "YouTube TV" } ?: return@launch "code"
      } else {
        var error: String? = "dial"
        if (target?.castPort != null) {
          error = session.connectCast(CastReceiver.YOUTUBE_APP_ID)
          if (error == null) {
            screenId = session.screenId()
            if (screenId == null) error = "screen"
          }
        }
        if (error != null && target?.dialAppsUrl != null) {
          session.closeCast(false)
          val client = DialClient(target.dialAppsUrl)
          val initial = client.state() ?: return@launch "dial"
          session.dial = client
          screenId = initial.screenId.takeIf { initial.running }
          if (screenId == null) {
            if (!initial.running && !client.launch()) return@launch "launch"
            val deadline = System.currentTimeMillis() + 20_000
            while (screenId == null && System.currentTimeMillis() < deadline) {
              Thread.sleep(800)
              screenId = client.state()?.screenId
            }
          }
          error = if (screenId != null) null else "screen"
        }
        if (error != null) return@launch error
      }
      if (lounge.playVideo(screenId, cleanId, positionSec, listId)) null else "lounge"
    }
  }

  fun selectTrack(source: String, kind: String, trackId: String): Boolean {
    val session = active ?: return false
    if (kind != "audio" && kind != "subtitles") return false
    return runCatching { session.selectTrack(source, kind == "subtitles", trackId) }.getOrDefault(false)
  }

  fun control(action: String, value: Double): Boolean {
    val session = active ?: return false
    if (action == "disconnect" || action == "stop") {
      end(session, stop = true)
      return true
    }
    return runCatching { session.control(action, value) }.getOrDefault(false)
  }

  private class Session(
    val id: String, val target: CastDevice?, var title: String, var url: String = "", var videoId: String = "",
    var tracks: CastTracks = CastTracks(),
  ) {
    val youtube get() = videoId.isNotBlank()
    var link: PKTubeLink? = null
    private var picture: DlnaClient? = null
    var name = target?.name.orEmpty()
    var lounge: YouTubeLounge? = null
    var dial: DialClient? = null
    var renderer: DlnaClient? = null
    private var dlna: DlnaClient.State? = null
    private var receiver: CastReceiver? = null
    private var app: CastApp? = null
    private var media: JSONObject? = null
    private var duration = 0L
    private var sampledAt = 0L
    private var heldRate: Double? = null
    private var videoStarted = false
    private var feedback = CastFeedback()
    private var sound = CastSound()
    private var lastSoundRequest = 0L
    private var queriedVolume = false
    private var volumePending = false
    private var mediaVolumeCommand = "SET_VOLUME"
    private var castRate: Double? = null
    private var castRateAt = 0L
    private var poll: ScheduledFuture<*>? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var failures = 0
    private var nextSync = 0L

    fun resetPlayback() {
      videoStarted = false
      media = null
      sampledAt = 0
      duration = 0
      nextSync = 0
      heldRate = null
      castRate = null
      castRateAt = 0
      feedback = CastFeedback()
      sound = CastSound()
      lastSoundRequest++
      volumePending = false
    }

    private fun syncTracks() {
      val tv = link?.state
      if (!youtube) {
        if (tv != null) tracks.updateBox(tv)
        return
      }
      val yt = lounge?.channel?.state
      val current = tv?.optString("videoId")?.ifBlank { null } ?: yt?.videoId
        ?: entry()?.optJSONObject("media")?.optString("contentId")?.takeIf { it == videoId } ?: return
      // Ignore the old nowPlaying packet between setPlaylist and the new load.
      if (current != videoId) {
        if (!videoStarted || !YouTubeLounge.isValidVideoId(current)) return
        videoId = current
        title = ""
        tracks = tracks.next(current)
        resetPlayback()
      }
      videoStarted = true
      if (tv != null) {
        tracks.updateBox(tv)
        if (tv.optBoolean("buffering") || !tv.has("audio")) return
      } else {
        if (yt != null) tracks.updateLounge(yt)
        if (yt?.buffering == true || (yt?.playing == null && entry()?.optString("playerState") !in listOf("PLAYING", "PAUSED"))) return
      }
      tracks.initial()?.let { selectTrack(current, false, it) }
    }

    fun selectTrack(source: String, text: Boolean, track: String): Boolean {
      val yt = lounge
      if (source != (if (youtube) videoId else url) || yt?.channel?.state?.videoId?.let { it != source } == true) return false
      if (!tracks.request(text, track)) return false
      var accepted = false
      try {
        link?.let { tv ->
          val request = JSONObject().put("action", if (text) "subtitles" else "audio")
            .put(if (text) "subtitleTrackId" else "audioTrackId", track)
          if (youtube) request.put("videoId", videoId)
          accepted = tv.exchange(request)
          if (accepted) tracks.updateBox(tv.state)
          return accepted
        }
        tracks.castSelection(text, track)?.let { selection ->
          val reply = confirmCurrent("EDIT_TRACKS_INFO", "activeTrackIds" to selection)
          if (reply != null && (!reply.has("activeTrackIds") || tracks.confirmed(text, track))) {
            accepted = true
            return true
          }
        }
        val params = tracks.loungeParams(text, track) ?: return false
        accepted = yt?.sendCommand(if (text) "setSubtitlesTrack" else "setAudioTrack", params) == true
        return accepted
      } finally {
        if (!accepted) tracks.reject(text)
      }
    }

    fun connectCast(appId: String): String? {
      val device = target ?: return "nodevice"
      val cast = CastReceiver(CastDeviceInfo(device.id, device.name, device.host, device.castPort ?: return "nocast", device.modelName))
      receiver = cast
      if (!cast.connect()) return "connect"
      app = cast.launch(appId) ?: return "launch"
      return null
    }

    fun screenId(): String? {
      val cast = receiver ?: return null
      val transport = app?.transportId ?: return null
      val result = AtomicReference<String?>()
      val ready = CountDownLatch(1)
      val handler: AppMessageHandler = { _, message ->
        val id = YouTubeLounge.parseScreenId(message.payload)
        if (id != null) { result.set(id); ready.countDown() }
        id != null
      }
      cast.onAppMessage(CastReceiver.YOUTUBE_MDX_NAMESPACE, handler)
      try {
        repeat(10) {
          if (!cast.sendMessage(CastReceiver.YOUTUBE_MDX_NAMESPACE, """{"type":"getMdxSessionStatus"}""", transport)) return null
          if (ready.await(1, TimeUnit.SECONDS)) return result.get()
        }
        return null
      } finally {
        cast.removeAppMessageHandler(CastReceiver.YOUTUBE_MDX_NAMESPACE, handler)
      }
    }

    fun loadMedia(stream: String, mime: String, position: Long, rate: Double): Boolean {
      val cast = receiver ?: return false
      val transport = app?.transportId ?: return false
      val item = JSONObject().put("contentId", stream).put("contentType", mime).put("streamType", "BUFFERED")
        .put("metadata", JSONObject().put("metadataType", 0).put("title", title))
      val load = JSONObject().put("type", "LOAD").put("media", item).put("autoplay", true)
        .put("currentTime", position / 1000.0).put("playbackRate", rate.coerceIn(0.5, 2.0))
      val deadline = System.currentTimeMillis() + 25_000
      var payload = load.toString()
      while (cast.isConnected && System.currentTimeMillis() < deadline) {
        val response = cast.request(CastProto.MEDIA_NS, payload, transport, 3_000) { json, _ ->
          json.optString("type") in setOf("MEDIA_STATUS", "LOAD_FAILED", "LOAD_CANCELLED", "INVALID_REQUEST")
        }?.let { JSONObject(it.payload) }
        if (response != null && response.optString("type") != "MEDIA_STATUS") return false
        val entry = response?.optJSONArray("status")?.optJSONObject(0)
        val content = entry?.optJSONObject("media")?.optString("contentId").orEmpty()
        if (entry != null && (content.isEmpty() || content == stream)) {
          when (entry.optString("playerState")) {
            "PLAYING", "PAUSED", "BUFFERING" -> { updateMedia(response); return true }
            "IDLE" -> if (entry.optString("idleReason").isNotBlank()) return false
          }
        }
        payload = """{"type":"GET_STATUS"}"""
        Thread.sleep(500)
      }
      return false
    }

    private fun updateMedia(response: JSONObject, receivedAt: Long = System.currentTimeMillis()) {
      if (receivedAt < sampledAt) return
      val entry = response.optJSONArray("status")?.optJSONObject(0)
      if (entry == null || entry.optString("playerState") == "IDLE") {
        if (!youtube) end(this, false, if (entry?.optString("idleReason") == "ERROR") "load" else "")
        return
      }
      if (youtube) {
        val content = entry.optJSONObject("media")?.optString("contentId").orEmpty()
        if (YouTubeLounge.isValidVideoId(content) && content != videoId) return
        if (content == videoId || lounge?.channel?.state?.videoId == videoId) tracks.updateMedia(entry)
      } else tracks.updateMedia(entry)
      entry.optDouble("playbackRate").takeIf { it.isFinite() && it > 0 }?.let {
        castRate = it
        castRateAt = receivedAt
      }
      val seconds = entry.optJSONObject("media")?.optDouble("duration", 0.0) ?: 0.0
      if (seconds > 0 && seconds.isFinite()) duration = (seconds * 1000).toLong()
      media = response
      sampledAt = receivedAt
    }

    fun watch(context: Context) {
      // TVs can advertise Cast/DIAL playback and an independent DLNA picture service.
      // Match only the exact network host, never infer it from a name or a YouTube PIN.
      if (target != null && link == null) {
        picture = renderer ?: (target.dlna ?: discovery?.pictureAt(target.host))
          ?.takeIf { it.rendering != null }?.let { DlnaClient(it) }
      }
      wifiLock = runCatching {
        context.getSystemService(WifiManager::class.java)?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pktube-cast")
          ?.apply { setReferenceCounted(false); acquire() }
      }.getOrNull()
      receiver?.let { cast ->
        cast.onDisconnected = { worker.execute { end(this, false, "connect") } }
        cast.onReceiverStatus = { status ->
          if (status.optJSONObject("status")?.has("applications") == true &&
            CastReceiver.appsOf(status).none { it.transportId == app?.transportId }) worker.execute { end(this, false) }
        }
        cast.onAppMessage(CastProto.MEDIA_NS) { response, _ ->
          if (response?.optString("type") == "MEDIA_STATUS") {
            val receivedAt = System.currentTimeMillis()
            worker.execute { if (active === this) updateMedia(response, receivedAt) }
          }
          true
        }
      }
      poll = worker.scheduleWithFixedDelay({
        if (active !== this) return@scheduleWithFixedDelay
        if (runCatching { sync() }.getOrDefault(false)) failures = 0
        else if (++failures >= 3) end(this, false, "connect")
      }, 600, if (youtube) 1800 else 3000, TimeUnit.MILLISECONDS)
    }

    private fun sync(): Boolean {
      link?.let {
        // The receiver answers false when its UI missed the poll deadline.
        // The link is still open; reserve disconnect for an IOException.
        if (!it.command("status")) return true
        if (it.state.optString("error") == "load") end(this, false, "load")
        else if (it.state.optBoolean("ended")) end(this, false)
        else syncTracks()
        return true
      }
      renderer?.let {
        val state = it.poll() ?: return false
        if (state.ended) { end(this, false); return true }
        dlna = state
        sampledAt = System.currentTimeMillis()
        return true
      }
      val cast = receiver
      if (cast != null && (!cast.isConnected || !cast.requestMediaStatus(app?.transportId ?: return false))) return false
      val yt = lounge
      if (yt != null) {
        syncTracks()
        if (!queriedVolume && yt.channel.active && yt.channel.state.volume == null) {
          queriedVolume = true
          yt.sendCommand("getVolume")
        }
        val now = System.currentTimeMillis()
        if (!yt.channel.active || now >= nextSync) {
          if (dial != null && dial?.state()?.running == false) { end(this, false); return true }
          if (!yt.sendCommand("getNowPlaying")) return false
          nextSync = now + if (entry()?.has("currentTime") == true) 20_000 else 6_000
        }
      }
      picture?.let {
        if (cast != null && (CastReceiver.volumeOf(cast.lastStatus) == null || soundRoute(false) == null || soundRoute(true) == null)
          || cast == null && yt?.channel?.state?.volume == null) it.pollSound()
        it.pollPicture()
      }
      return true
    }

    private fun entry() = media?.optJSONArray("status")?.optJSONObject(0)
    private fun supports(command: Int) = CastReceiver.supports(media, command)
    private fun soundRoute(mute: Boolean) = sound.route(mute, receiver, media, picture, lounge?.channel?.state)

    private fun soundLevel(route: CastSound.Route?) = when (route) {
      CastSound.Route.STREAM -> entry()?.optJSONObject("volume")?.optDouble("level")
      CastSound.Route.DEVICE -> CastReceiver.volumeOf(receiver?.lastStatus)?.first
      CastSound.Route.RENDERING -> picture?.volumeLevel
      CastSound.Route.LOUNGE -> lounge?.channel?.state?.volume
      null -> null
    }

    private fun speed(): Double {
      link?.let { return it.state.optDouble("rate", 1.0) }
      renderer?.let { return it.rate }
      val yt = lounge?.channel?.state
      val now = System.currentTimeMillis()
      if (yt != null) {
        feedback.observeRate(yt.rate, yt.rateAt, now)
        feedback.observeRate(castRate, castRateAt, now)
      }
      return if (yt?.rate != null && yt.rateAt >= castRateAt) yt.rate else castRate ?: yt?.rate ?: 1.0
    }

    fun status(): Map<String, Any> {
      link?.let { tv ->
        return buildMap {
          tv.putStatus(this)
          put("playerVolume", true)
          tracks.putStatus(this)
          put("connected", true); put("loaded", true); put("mode", if (youtube) "youtube" else "media")
          put("transport", "PKTube TV"); put("device", name); put("deviceId", id); put("rates", RATES)
          put("title", tv.state.optString("title").ifBlank { title }); put("url", url)
          put("videoId", tv.state.optString("videoId").ifBlank { videoId })
        }
      }
      val yt = lounge?.channel?.state?.takeIf { videoStarted || it.videoId == null || it.videoId == videoId }
      val rendererState = dlna
      val item = entry()
      val state = item?.optString("playerState")
      val playback = yt?.takeIf { state.isNullOrEmpty() || it.playbackAt >= sampledAt }
      val buffering = rendererState?.buffering ?: playback?.buffering ?: (state == "BUFFERING" || state == "LOADING" ||
        (state == null && (renderer != null || (youtube && yt?.playing == null))))
      val playing = !buffering && (rendererState?.playing ?: playback?.playing ?: (state == "PLAYING"))
      val total = rendererState?.durationMs ?: yt?.duration?.let { (it * 1000).toLong() } ?: duration
      val liveRange = if (youtube) null else CastReceiver.liveSeekRange(item)
      val castSeconds = item?.optDouble("currentTime")?.takeIf { it.isFinite() && it >= 0 }
      val useLounge = CastFeedback.useLoungePosition(yt, sampledAt, castSeconds != null)
      val seconds = if (useLounge) yt?.position else castSeconds
      val base = rendererState?.positionMs ?: ((seconds ?: 0.0) * 1000).toLong()
      val at = if (useLounge) yt?.positionAt ?: 0L else sampledAt
      val rate = speed()
      val now = System.currentTimeMillis()
      val actual = estimatePosition(base, liveRange?.last ?: total,
        if (at > 0) now - at else 0, rate, playing).coerceAtLeast(liveRange?.first ?: 0)
      val pending = feedback.pendingSeek(actual, at, now)
      val position = pending ?: actual
      val seekable = if (renderer != null) rendererState?.seekable == true
        else liveRange != null || total > 0 || (!youtube && supports(CastReceiver.COMMAND_SEEK))
      val volumeRoute = soundRoute(false)
      val level = rendererState?.volume ?: soundLevel(volumeRoute)
      val muted = rendererState?.muted ?: if (sound.silencedByGain(volumeRoute, level)) true else when (soundRoute(true)) {
        CastSound.Route.STREAM -> item?.optJSONObject("volume")?.optBoolean("muted")
        CastSound.Route.DEVICE -> CastReceiver.volumeOf(receiver?.lastStatus)?.second
        CastSound.Route.RENDERING -> picture?.muted
        CastSound.Route.LOUNGE -> yt?.muted
        null -> if (youtube && level != null && level > 0) false else null
      }
      val transport = when { renderer != null -> "DLNA"; dial != null -> "DIAL"; receiver != null -> "Cast"; else -> "YouTube TV" }
      return buildMap {
        put("connected", true); put("loaded", true); put("mode", if (youtube) "youtube" else "media")
        put("device", name); put("deviceId", id); put("transport", transport)
        put("title", title); put("videoId", yt?.videoId ?: videoId); put("url", url)
        put("playing", playing); put("buffering", buffering); put("position", position); put("duration", total)
        put("seekable", seekable)
        liveRange?.let { put("seekStart", it.first); put("seekEnd", it.last) }
        put("rate", rate); put("rates", renderer?.rates ?: RATES)
        put("seekPending", pending != null)
        put("ratePending", feedback.pendingRate != null); put("rateUnconfirmed", feedback.rateUnconfirmed)
        put("volumeSupported", level != null); put("muteSupported", muted != null)
        put("volumeLocked", level == null && !buffering)
        put("volumePending", volumePending)
        put("playerVolume", volumeRoute == CastSound.Route.STREAM || volumeRoute == CastSound.Route.LOUNGE)
        tracks.putStatus(this)
        put("volume", level ?: 0.0); put("muted", muted ?: false)
        picture?.let { screen ->
          screen.brightnessLevel?.let { put("brightness", it) }
          screen.zoomLevel?.let { put("zoom", it) }
          if (screen.zoomLevels.isNotEmpty()) put("zoomLevels", screen.zoomLevels)
        }
      }
    }

    private fun adjustSound(action: String, level: Double): Boolean {
      val mute = action == "mute"
      val gain = soundRoute(false)
      val current = soundLevel(gain)
      val restore = sound.silencedByGain(gain, current)
      if (!mute) sound.clearGainMute()
      // Don't copy a high player gain to a quieter hardware output on fallback.
      while (true) {
        val route = soundRoute(mute)
        if (mute && youtube && gain != null && current != null &&
          (restore || route == null || (route == CastSound.Route.LOUNGE && lounge?.channel?.state?.muted != true))) {
          return sound.toggleGain(gain, current, level > 0.5) { sendSound(gain, false, it) }
        }
        if (route == null) return false
        if (!mute && route != gain && level > (soundLevel(route) ?: return false)) return false
        if (sendSound(route, mute, level)) return true
        sound.reject(route, mute)
        if (route != CastSound.Route.RENDERING) picture?.pollSound()
      }
    }

    private fun sendSound(route: CastSound.Route, mute: Boolean, level: Double): Boolean {
      val target = if (mute) null else level
      val muted = if (mute) level > 0.5 else null
      return when (route) {
        CastSound.Route.DEVICE -> receiver?.setVolume(target, muted) == true
        CastSound.Route.RENDERING -> picture?.adjustSound(if (mute) "mute" else "volume", level) == true
        CastSound.Route.STREAM -> {
          val volume = JSONObject().put("level", target).put("muted", muted)
          // CAF names this SET_VOLUME; older media receivers use VOLUME.
          fun set(command: String): Boolean {
            val result = confirmCurrent(command, "volume" to volume)
            if (!CastReceiver.volumeMatches(result?.optJSONObject("volume"), target, muted)) return false
            mediaVolumeCommand = command
            return true
          }
          set(mediaVolumeCommand) || set(if (mediaVolumeCommand == "SET_VOLUME") "VOLUME" else "SET_VOLUME")
        }
        CastSound.Route.LOUNGE -> {
          val yt = lounge ?: return false
          val current = yt.channel.state.volume ?: return false
          val percent = ((target ?: current) * 100).roundToInt()
          val request = ++lastSoundRequest
          val sent = yt.sendCommand("setVolume", mapOf("volume" to percent.toString(), "muted" to (muted ?: false).toString()))
          volumePending = sent
          if (sent) worker.schedule({
            if (active === this && request == lastSoundRequest) {
              val state = yt.channel.state
              volumePending = false
              if (if (mute) state.muted != muted else abs((state.volume ?: -1.0) - level) > 0.03) sound.reject(route, mute)
            }
          }, 2500, TimeUnit.MILLISECONDS)
          sent
        }
      }
    }

    private fun setCastRate(value: Double): Boolean {
      val reply = confirmCurrent("SET_PLAYBACK_RATE", "playbackRate" to value) ?: return false
      return abs(reply.optDouble("playbackRate") - value) < 0.001
    }

    private fun setYouTubeRate(yt: YouTubeLounge, value: Double): Boolean {
      if (value !in 0.25..2.0) return false
      val request = feedback.requestRate(value, System.currentTimeMillis())
      val castFirst = supports(CastReceiver.COMMAND_PLAYBACK_RATE)
      if (castFirst && setCastRate(value)) return true
      val sent = yt.sendCommand("setPlaybackSpeed", mapOf("playbackSpeed" to value.toString()))
      nextSync = 0
      if (!sent) return !castFirst && setCastRate(value)
      // Some TV apps silently drop the Lounge command but accept Cast media
      // commands. Don't let a delayed fallback override a released 2× hold.
      if (!castFirst && receiver != null) worker.schedule({
        if (active === this && feedback.pendingRate === request) {
          speed()
          if (feedback.pendingRate === request) setCastRate(value)
        }
      }, 900, TimeUnit.MILLISECONDS)
      return true
    }

    fun control(action: String, value: Double): Boolean {
      if (!value.isFinite()) return false
      val level = value.coerceIn(0.0, 1.0)
      val yt = lounge
      val cast = receiver
      if (action == "boost") {
        if (value > 0) {
          if (heldRate != null) return false
          val previous = speed()
          if (!control("rate", 2.0)) return false
          heldRate = previous
          return true
        }
        val previous = heldRate ?: return true
        heldRate = null
        return control("rate", previous)
      }
      link?.let {
        if (!it.command(action, value)) return false
        return when (action) {
          "rate" -> abs(it.state.optDouble("rate") - value) < 0.001
          "volume" -> abs(it.state.optDouble("volume") - level) < 0.01
          "mute" -> it.state.optBoolean("muted") == (level > 0.5)
          "quality" -> value % 1 == 0.0 && value in 0.0..4320.0 && it.state.optInt("videoQuality", -1) == value.toInt()
          else -> true
        }
      }
      if (action == "brightness" || action == "zoom") return picture?.control(action, value) == true
      renderer?.let { client ->
        val ok = client.control(action, value)
        if (ok) {
          val state = dlna
          if (state != null) {
            dlna = when (action) {
              "volume" -> state.copy(volume = level)
              "mute" -> state.copy(muted = level > 0.5)
              "seek" -> state.copy(positionMs = value.toLong()).also { sampledAt = System.currentTimeMillis() }
              "play" -> state.copy(playing = true, buffering = false).also { sampledAt = System.currentTimeMillis() }
              "pause" -> state.copy(playing = false, buffering = false).also { sampledAt = System.currentTimeMillis() }
              else -> state
            }
          }
        }
        return ok
      }
      if (action == "volume" || action == "mute") return adjustSound(action, level)
      val seconds = value.coerceAtLeast(0.0) / 1000.0
      if (yt != null) {
        when (action) {
          "play", "pause" -> {
            val ok = yt.sendCommand(action)
            if (ok) nextSync = 0
            return ok
          }
          "next", "previous" -> return yt.sendCommand(action)
          "seek" -> {
            val at = System.currentTimeMillis()
            val ok = yt.sendCommand("seekTo", mapOf("newTime" to seconds.toInt().toString()))
            if (ok) {
              feedback.seek(value.toLong(), at)
              nextSync = 0
              app?.let { cast?.requestMediaStatus(it.transportId) }
            }
            return ok
          }
          "rate" -> return setYouTubeRate(yt, value)
        }
      }
      val transport = app?.transportId ?: return false
      val sessionId = entry()?.optInt("mediaSessionId") ?: return false
      if (cast == null) return false
      fun send(type: String, vararg fields: Pair<String, Any>) = cast.mediaCommand(transport, sessionId, type, *fields)
      return when (action) {
        "play" -> send("PLAY")
        "pause" -> send("PAUSE")
        "seek" -> {
          val range = CastReceiver.liveSeekRange(entry())
          val target = value.toLong().coerceIn(range?.first ?: 0, range?.last ?: duration.takeIf { it > 0 } ?: Long.MAX_VALUE)
          confirmMediaCommand(cast, transport, sessionId, "SEEK", "currentTime" to target / 1_000.0) != null
        }
        "rate" -> value in 0.5..2.0 && setCastRate(value)
        else -> false
      }
    }

    private fun confirmCurrent(type: String, field: Pair<String, Any>): JSONObject? {
      val id = entry()?.optInt("mediaSessionId", -1)?.takeIf { it >= 0 } ?: return null
      return confirmMediaCommand(receiver ?: return null, app?.transportId ?: return null, id, type, field)
    }

    // Receiver masks can omit a working command. Seek and rate show the actual
    // reply, not merely whether the socket accepted the write.
    private fun confirmMediaCommand(
      cast: CastReceiver, transport: String, sessionId: Int, type: String, field: Pair<String, Any>,
    ): JSONObject? {
      val payload = CastProto.json(type, 0, "mediaSessionId" to sessionId, field)
      val reply = cast.request(CastProto.MEDIA_NS, payload, transport, if (youtube) 1200 else 2500) { json, _ ->
        when (json.optString("type")) {
          "MEDIA_STATUS", "INVALID_REQUEST", "INVALID_PLAYER_STATE", "ERROR" -> true
          else -> false
        }
      } ?: return null
      val response = JSONObject(reply.payload)
      if (response.optString("type") != "MEDIA_STATUS") return null
      val updated = response.optJSONArray("status")?.optJSONObject(0) ?: return null
      if (updated.optInt("mediaSessionId") != sessionId) return null
      updateMedia(response)
      return updated
    }

    fun closeCast(stop: Boolean) {
      receiver?.let { cast ->
        cast.onDisconnected = null
        cast.onReceiverStatus = null
        if (stop) app?.let { cast.stopApp(it) }
        cast.close()
      }
      receiver = null
      app = null
    }

    fun close(stop: Boolean) {
      poll?.cancel(false)
      link?.close()
      if (stop) {
        if (lounge != null && receiver == null && dial == null) runCatching { lounge?.sendCommand("stopVideo") }
        dial?.stop()
        renderer?.stop()
      }
      closeCast(stop)
      lounge?.channel?.close()
      CastProxy.stop()
      wifiLock?.let { if (it.isHeld) it.release() }
    }
  }

  internal fun estimatePosition(base: Long, duration: Long, elapsed: Long, rate: Double, playing: Boolean): Long {
    val advance = if (playing) (elapsed.coerceIn(0, 60_000) * rate).toLong() else 0L
    return (base + advance).coerceIn(0, if (duration > 0) duration else Long.MAX_VALUE)
  }

  private fun mimeType(url: String): String? {
    if (!url.startsWith("https://", true) && !url.startsWith("http://", true)) return null
    return when (url.substringBefore('#').substringBefore('?').substringAfterLast('.').lowercase()) {
      "m3u8" -> "application/x-mpegURL"
      "mpd" -> "application/dash+xml"
      "mp4", "m4v" -> "video/mp4"
      "webm" -> "video/webm"
      "mkv" -> "video/x-matroska"
      "mp3" -> "audio/mpeg"
      "m4a", "aac" -> "audio/mp4"
      else -> null
    }
  }
}
