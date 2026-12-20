package com.mondary.pktubetv

import android.content.Context
import android.net.ConnectivityManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import android.net.Uri
import java.security.SecureRandom
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** One local-network session, open only while the TV is explicitly in Receive mode. */
internal class PhoneReceiver(
  private val activity: MainActivity,
  private val waiting: (String, String) -> Unit,
  private val request: (JSONObject, (JSONObject) -> Unit) -> Unit,
  private val finish: (Boolean) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val nsd = activity.getSystemService(Context.NSD_SERVICE) as NsdManager
  private val registration = object : NsdManager.RegistrationListener {
    override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) = Unit
    override fun onServiceRegistered(info: NsdServiceInfo) = Unit
    override fun onServiceUnregistered(info: NsdServiceInfo) = Unit
    override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) = Unit
  }
  private val listener = ServerSocket()
  @Volatile private var current: Socket? = null
  @Volatile private var closed = false
  private var advertised = false

  fun start() {
    val network = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val host = network.getLinkProperties(network.activeNetwork)?.linkAddresses?.map { it.address }
      ?.firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
    if (host == null) { finish(false); return }
    Thread({
      var paired = false
      try {
        val code = SecureRandom().nextInt(1_000_000).toString().padStart(6, '0')
        listener.reuseAddress = true
        listener.bind(InetSocketAddress(host, 39472), 2)
        listener.soTimeout = 180_000
        main.post {
          if (closed) return@post
          val service = NsdServiceInfo().apply {
            serviceName = "PKTube TV · ${Build.MODEL}"
            serviceType = "_pktubetv._tcp."
            port = listener.localPort
          }
          advertised = runCatching { nsd.registerService(service, NsdManager.PROTOCOL_DNS_SD, registration) }.isSuccess
          waiting(host.hostAddress.orEmpty(), code)
        }
        // A fresh PIN is required after five attempts, a timeout or a disconnect.
        for (attempt in 1..5) {
          if (closed) break
          listener.accept().use { socket ->
            current = socket
            if (closed || !socket.inetAddress.isSiteLocalAddress) return@use
            socket.soTimeout = 4000
            socket.tcpNoDelay = true
            val input = DataInputStream(socket.getInputStream())
            val output = DataOutputStream(socket.getOutputStream())
            val hello = try { JSONObject(input.readUTF()) } catch (_: IOException) { return@use } catch (_: JSONException) { return@use }
            paired = hello.optString("action") == "pair" && hello.optString("code") == code
            output.writeUTF(JSONObject().put("ok", paired).toString())
            if (!paired) return@use
            listener.close()
            main.post { unpublish() }
            socket.soTimeout = 45_000
            while (!closed) {
              val message = JSONObject(input.readUTF())
              val action = message.optString("action")
              if (action == "stop") break
              // The player validates the command and source. Bind all stream
              // requests to the authenticated phone, not an arbitrary LAN host.
              if (action == "load" && message.has("url") &&
                Uri.parse(message.optString("url")).host != socket.inetAddress.hostAddress) {
                output.writeUTF("""{"ok":false}""")
                continue
              }
              val result = ArrayBlockingQueue<JSONObject>(1)
              val dispatch = Runnable { if (!closed) request(message) { result.offer(it) } }
              main.post(dispatch)
              // A slow WebView frame is a missed sample, not a lost connection.
              // Keep each reply isolated: late callbacks cannot answer the next poll.
              val reply = result.poll(4, TimeUnit.SECONDS)
              if (reply == null) main.removeCallbacks(dispatch)
              output.writeUTF(encodeReply(reply))
            }
          }
          if (paired) break
        }
      } catch (_: IOException) {
        // Back, disconnect, an expired pairing screen or an unreachable LAN.
      } catch (_: JSONException) {
        // Malformed input ends this connection, never a partial command.
      } finally {
        main.post { if (!closed) finish(paired) }
      }
    }, "pktube-receive").start()
  }

  // Each writeUTF frame holds 65,535 bytes. Keep the active track in unusually
  // large menus and leave the player's cached snapshots intact.
  private fun encodeReply(reply: JSONObject?): String {
    if (reply == null) return """{"ok":false}"""
    val json = reply.toString()
    if (json.length <= 65535 / 3 || json.sumOf { if (it.code < 128) 1L else if (it.code < 2048) 2L else 3L } <= 65535) return json
    for (key in listOf("audio", "subtitles")) {
      val menu = reply.optJSONObject(key) ?: continue
      val list = menu.optJSONArray("tracks") ?: continue
      val current = menu.optString("currentId")
      val limited = JSONArray()
      for (i in 0 until list.length()) {
        val item = list.getJSONObject(i)
        if (i < 40 || item.optString("id") == current) limited.put(item)
      }
      reply.put(key, JSONObject().put("tracks", limited).put("currentId", menu.opt("currentId")))
    }
    return reply.toString()
  }

  private fun unpublish() {
    if (advertised) runCatching { nsd.unregisterService(registration) }
    advertised = false
  }

  fun close() {
    closed = true
    unpublish()
    runCatching { listener.close() }
    runCatching { current?.close() }
  }
}
