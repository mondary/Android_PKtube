package expo.modules.pkweb

import android.util.Log
import java.io.Closeable
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import org.json.JSONObject

/** What the network knows about a Cast receiver: where it is and how it names itself. */
internal class CastDeviceInfo(
  val id: String,
  val name: String,
  val host: InetAddress,
  val port: Int,
  val modelName: String,
)

/** An application running on a receiver; messages to it travel to its transport id. */
internal class CastApp(val appId: String, val displayName: String, val transportId: String, val sessionId: String)

/** A handler for the messages of a running application; true when it consumed the message. */
internal typealias AppMessageHandler = (JSONObject?, CastProto.Message) -> Boolean

/**
 * The receiver channel of a Cast device (port 8009): which application runs,
 * launching and stopping applications, the device volume, and messages to a
 * running application.
 */
internal class CastReceiver(val device: CastDeviceInfo) : Closeable {
  companion object {
    private const val TAG = "CastReceiver"
    const val YOUTUBE_APP_ID = "233637DE"
    // Android TV and Google TV report their native YouTube app under this id.
    const val YOUTUBE_TV_APP_ID = "2C6A6E3D"
    const val DEFAULT_MEDIA_APP_ID = "CC1AD845"
    const val YOUTUBE_MDX_NAMESPACE = "urn:x-cast:com.google.youtube.mdx"
    val YOUTUBE_APPS = setOf(YOUTUBE_APP_ID, YOUTUBE_TV_APP_ID)
    // Media command bits of a MEDIA_STATUS "supportedMediaCommands".
    const val COMMAND_PAUSE = 1
    const val COMMAND_SEEK = 2
    const val COMMAND_STREAM_VOLUME = 4
    const val COMMAND_STREAM_MUTE = 8
    const val COMMAND_PLAYBACK_RATE = 8192

    fun supports(status: JSONObject?, command: Int): Boolean {
      val entry = status?.optJSONArray("status")?.optJSONObject(0) ?: return false
      val mask = entry.optInt("supportedMediaCommands", 0)
      return mask and command == command
    }

    fun isYouTubeApp(appId: String?) = appId in YOUTUBE_APPS

    /** True when a running app answers a launch of [wantedAppId] (YouTube has two ids). */
    fun sameApp(wantedAppId: String, appId: String) =
      appId == wantedAppId || (isYouTubeApp(wantedAppId) && isYouTubeApp(appId))

    /** The applications a RECEIVER_STATUS payload lists. */
    fun appsOf(status: JSONObject?): List<CastApp> {
      val applications = status?.optJSONObject("status")?.optJSONArray("applications") ?: return emptyList()
      val apps = mutableListOf<CastApp>()
      for (index in 0 until applications.length()) {
        val app = applications.optJSONObject(index) ?: continue
        val appId = app.optString("appId")
        val transportId = app.optString("transportId")
        if (appId.isBlank() || transportId.isBlank()) continue
        apps.add(CastApp(appId, app.optString("displayName"), transportId, app.optString("sessionId")))
      }
      return apps
    }

    fun liveSeekRange(entry: JSONObject?): LongRange? {
      val window = entry?.optJSONObject("liveSeekableRange") ?: return null
      val start = window.optDouble("start")
      val end = window.optDouble("end")
      if (!start.isFinite() || !end.isFinite() || start < 0 || end <= start) return null
      val lower = (start * 1_000).toLong()
      val upper = (end * 1_000).toLong()
      return if (upper > lower) lower..upper else null
    }

    fun volumeOf(status: JSONObject?): Pair<Double, Boolean>? {
      val volume = status?.optJSONObject("status")?.optJSONObject("volume") ?: return null
      if (volume.optString("controlType").equals("fixed", true)) return null
      val level = volume.optDouble("level").takeIf { it in 0.0..1.0 } ?: return null
      return level to volume.optBoolean("muted", false)
    }

    fun volumeMatches(volume: JSONObject?, level: Double?, muted: Boolean?): Boolean {
      if (volume == null) return false
      if (muted != null && (!volume.has("muted") || volume.optBoolean("muted") != muted)) return false
      val step = volume.optDouble("stepInterval", 0.0).coerceIn(0.0, 1.0)
      return level == null || kotlin.math.abs(volume.optDouble("level") - level) <= maxOf(0.01, step / 2)
    }
  }

  @Volatile private var socket: CastSocket? = null
  @Volatile var lastStatus: JSONObject? = null
    private set
  // Handlers by application namespace; each namespace has one socket listener forwarding to them.
  private val handlers = ConcurrentHashMap<String, CopyOnWriteArrayList<AppMessageHandler>>()

  /** Unsolicited receiver changes: an app stopped from the TV remote, volume keys on the device. */
  @Volatile var onReceiverStatus: ((JSONObject) -> Unit)? = null
  @Volatile var onDisconnected: (() -> Unit)? = null

  val isConnected: Boolean get() = socket?.isConnected == true

  fun connect(timeoutMs: Int = 5_000): Boolean {
    if (socket?.isConnected == true) return true
    socket?.close()
    socket = null
    return try {
      val created = CastSocket.open(device.host, device.port, timeoutMs)
      created.onClosed = {
        socket = null
        onDisconnected?.invoke()
      }
      created.addListener(CastProto.RECEIVER_NS) { message ->
        val json = parse(message.payload)
        if (json?.optString("type") == "RECEIVER_STATUS") {
          lastStatus = json
          onReceiverStatus?.invoke(json)
        }
      }
      socket = created
      created.connect()
      true
    } catch (error: Exception) {
      Log.w(TAG, "connect to ${device.name} failed: ${error.message}")
      false
    }
  }

  fun onAppMessage(namespace: String, handler: AppMessageHandler) {
    val list = handlers.getOrPut(namespace) {
      // One socket listener per namespace forwards to every handler of it.
      socket?.addListener(namespace) { message -> dispatch(namespace, message) }
      CopyOnWriteArrayList()
    }
    list.add(handler)
  }

  fun removeAppMessageHandler(namespace: String, handler: AppMessageHandler) {
    handlers[namespace]?.remove(handler)
  }

  private fun dispatch(namespace: String, message: CastProto.Message) {
    val json = parse(message.payload)
    for (handler in handlers[namespace].orEmpty()) {
      if (handler(json, message)) return
    }
  }

  private fun parse(payload: String): JSONObject? = try { JSONObject(payload) } catch (_: Exception) { null }

  fun status(): JSONObject? {
    val socket = socket ?: return null
    return socket
      .request(CastProto.RECEIVER_NS, """{"type":"GET_STATUS"}""") { json, _ -> json.optString("type") == "RECEIVER_STATUS" }
      ?.let { parse(it.payload) }?.also { lastStatus = it }
  }

  /**
   * Opens the virtual connection to an application. A receiver ignores the
   * media and MDX messages of a transport it has not been connected to.
   */
  fun connectTo(app: CastApp) {
    val socket = socket ?: return
    socket.send(CastProto.CONNECTION_NS, """{"type":"CONNECT"}""", app.transportId)
  }

  /** Launches [appId] unless it already runs, and answers the running application. */
  fun launch(appId: String, timeoutMs: Long = 25_000): CastApp? {
    val socket = socket ?: return null
    fun matching(status: JSONObject?) = appsOf(status).firstOrNull { sameApp(appId, it.appId) }
    matching(status())?.let { connectTo(it); return it }
    val deadline = System.currentTimeMillis() + timeoutMs
    val launch = JSONObject().put("type", "LAUNCH").put("appId", appId)
    val reply = socket.request(CastProto.RECEIVER_NS, launch.toString(), timeoutMs = 4_000) { json, _ ->
      json.optString("type") == "LAUNCH_ERROR" || json.optString("type") == "RECEIVER_STATUS"
    }?.let { parse(it.payload) }
    if (reply?.optString("type") == "LAUNCH_ERROR") return null
    if (reply != null) lastStatus = reply
    while (isConnected && System.currentTimeMillis() < deadline) {
      matching(lastStatus)?.let { connectTo(it); return it }
      Thread.sleep(400)
      status()
    }
    return null
  }

  fun stopApp(app: CastApp) {
    val socket = socket ?: return
    socket.send(CastProto.RECEIVER_NS, CastProto.json("STOP", socket.nextId(), "sessionId" to app.sessionId.ifBlank { app.transportId }))
  }

  fun setVolume(level: Double? = null, muted: Boolean? = null): Boolean {
    val socket = socket ?: return false
    val volume = JSONObject()
    level?.let { volume.put("level", it.coerceIn(0.0, 1.0)) }
    muted?.let { volume.put("muted", it) }
    val payload = CastProto.json("SET_VOLUME", 0, "volume" to volume)
    val reply = socket.request(CastProto.RECEIVER_NS, payload, timeoutMs = 1500) { json, _ ->
      json.optString("type") in setOf("RECEIVER_STATUS", "INVALID_REQUEST", "ERROR")
    } ?: return false
    val response = parse(reply.payload) ?: return false
    if (response.optString("type") != "RECEIVER_STATUS") return false
    lastStatus = response
    return volumeOf(response) != null && volumeMatches(response.optJSONObject("status")?.optJSONObject("volume"), level, muted)
  }

  fun requestMediaStatus(transportId: String): Boolean {
    val socket = socket ?: return false
    return socket.send(CastProto.MEDIA_NS, CastProto.json("GET_STATUS", socket.nextId()), transportId)
  }

  fun mediaCommand(transportId: String, sessionId: Int, type: String, vararg fields: Pair<String, Any>): Boolean {
    val socket = socket ?: return false
    val payload = CastProto.json(type, socket.nextId(), "mediaSessionId" to sessionId, *fields)
    return socket.send(CastProto.MEDIA_NS, payload, transportId)
  }

  fun sendMessage(namespace: String, payload: String, transportId: String): Boolean {
    val socket = socket ?: return false
    return socket.send(namespace, payload, transportId)
  }

  fun request(
    namespace: String,
    payload: String,
    transportId: String,
    timeoutMs: Long = 8_000,
    predicate: (JSONObject, CastProto.Message) -> Boolean,
  ): CastProto.Message? {
    val socket = socket ?: return null
    return socket.request(namespace, payload, transportId, timeoutMs, predicate)
  }

  override fun close() {
    socket?.close()
    socket = null
  }
}
