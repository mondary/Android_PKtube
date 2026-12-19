package expo.modules.pkweb

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import org.json.JSONObject

/** One ordered connection to a TV explicitly put in Receive mode. Never persist its code. */
internal class PKTubeLink private constructor(private val socket: Socket) {
  private val input = DataInputStream(socket.getInputStream())
  private val output = DataOutputStream(socket.getOutputStream())
  var state = JSONObject()
    private set
  private var receivedAt = 0L

  companion object {
    const val PORT = 39472
    private val pin = Regex("[0-9]{6}")
    private val zoomLevels = listOf(-1, -2, 0, 100)

    fun connect(address: InetAddress, code: String): PKTubeLink? {
      if (!pin.matches(code) || !address.isSiteLocalAddress) return null
      val socket = Socket()
      try {
        socket.connect(InetSocketAddress(address, PORT), 3500)
        socket.soTimeout = 5000
        socket.tcpNoDelay = true
        val link = PKTubeLink(socket)
        if (link.exchange(JSONObject().put("action", "pair").put("code", code))) return link
        socket.close()
        return null
      } catch (e: Exception) {
        socket.close()
        throw e
      }
    }
  }

  fun exchange(request: JSONObject): Boolean {
    // Both endpoints use a length-prefixed UTF frame (maximum 65535 bytes).
    try {
      output.writeUTF(request.toString())
      val reply = JSONObject(input.readUTF())
      if (!reply.optBoolean("ok")) return false
      state = reply
      receivedAt = System.currentTimeMillis()
      return true
    } catch (e: IOException) {
      socket.close()
      throw e
    }
  }

  fun command(action: String, value: Double = 0.0) = exchange(JSONObject().put("action", action).put("value", value))

  fun putStatus(dest: MutableMap<String, Any>) {
    val duration = state.optLong("duration").coerceAtLeast(0)
    val playing = state.optBoolean("playing")
    val buffering = state.optBoolean("buffering")
    val rate = state.optDouble("rate", 1.0)
    val pos = PKCast.estimatePosition(state.optLong("position"), duration, System.currentTimeMillis() - receivedAt, rate, playing && !buffering)
    with(dest) {
      put("playing", playing); put("buffering", buffering); put("position", pos); put("duration", duration)
      put("seekable", state.optBoolean("seekable")); put("rate", rate)
      put("volumeSupported", true); put("muteSupported", true)
      put("volume", state.optDouble("volume", 1.0).coerceIn(0.0, 1.0)); put("muted", state.optBoolean("muted"))
      put("brightness", state.optDouble("brightness", 1.0).coerceIn(0.0, 1.0))
      put("zoom", state.optInt("zoom")); put("zoomLevels", zoomLevels)
      put("zoomProgress", state.optInt("zoomProgress", state.optInt("zoom")).coerceIn(0, 100))
    }
  }

  fun close() = socket.close()
}
