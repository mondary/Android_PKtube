package expo.modules.pkweb

import android.util.Log
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import org.json.JSONObject

/**
 * One TLS connection to a Cast receiver: the CASTV2 protocol over port 8009.
 * Receivers present a self-signed certificate, which every Cast sender accepts.
 */
internal class CastSocket : Closeable {
  private val socket: Socket
  private var ping: java.util.concurrent.ScheduledFuture<*>? = null
  @Volatile private var closed = false
  private val requestId = AtomicInteger(0)
  private val pending = ConcurrentHashMap<Int, Pending>()
  private val listeners = CopyOnWriteArrayList<Pair<String, (CastProto.Message) -> Unit>>()
  @Volatile var onClosed: (() -> Unit)? = null

  private class Pending(val predicate: (JSONObject, CastProto.Message) -> Boolean, val latch: java.util.concurrent.CountDownLatch) {
    @Volatile var message: CastProto.Message? = null
  }

  val isConnected: Boolean get() = !closed && socket.isConnected && !socket.isClosed

  companion object {
    private const val TAG = "CastSocket"
    private const val MAX_FRAME = 8 * 1024 * 1024
    private val heartbeats = java.util.concurrent.Executors.newSingleThreadScheduledExecutor()

    fun open(host: InetAddress, port: Int, timeoutMs: Int): CastSocket {
      val trust = arrayOf<TrustManager>(object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) = Unit
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) = Unit
        override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf()
      })
      val plain = Socket()
      try {
        plain.connect(InetSocketAddress(host, port), timeoutMs)
        plain.tcpNoDelay = true
        plain.keepAlive = true
        val context = SSLContext.getInstance("TLS")
        context.init(null, trust, SecureRandom())
        val ssl = context.socketFactory.createSocket(plain, host.hostAddress, port, true) as SSLSocket
        ssl.soTimeout = timeoutMs
        ssl.startHandshake()
        // The heartbeat keeps an idle receiver talking and bounds a silent Wi-Fi loss.
        ssl.soTimeout = 25_000
        return CastSocket(ssl)
      } catch (error: Exception) {
        plain.close()
        throw error
      }
    }
  }

  private constructor(ssl: SSLSocket) {
    socket = ssl
  }

  /** Starts the reader thread and announces the sender to the receiver. */
  fun connect() {
    val stream = DataInputStream(socket.getInputStream())
    ping = heartbeats.scheduleWithFixedDelay({
      send(CastProto.HEARTBEAT_NS, """{"type":"PING"}""")
    }, 5, 5, java.util.concurrent.TimeUnit.SECONDS)
    val thread = Thread({ readLoop(stream) }, "cast-reader")
    thread.isDaemon = true
    thread.start()
    send(CastProto.CONNECTION_NS, """{"type":"CONNECT"}""")
  }

  fun addListener(namespace: String, listener: (CastProto.Message) -> Unit) {
    listeners.add(namespace to listener)
  }

  fun nextId() = requestId.incrementAndGet()

  fun send(namespace: String, payload: String, destination: String = "receiver-0"): Boolean {
    if (closed) return false
    return try {
      synchronized(socket) {
        socket.getOutputStream().write(CastProto.encode(namespace, payload, destination = destination))
        socket.getOutputStream().flush()
      }
      true
    } catch (error: IOException) {
      Log.w(TAG, "send failed: ${error.message}")
      close()
      false
    }
  }

  /** Sends a message on [namespace] and waits for the reply that satisfies [predicate]. */
  fun request(
    namespace: String,
    payload: String,
    destination: String = "receiver-0",
    timeoutMs: Long = 8_000,
    predicate: (JSONObject, CastProto.Message) -> Boolean,
  ): CastProto.Message? {
    val id = nextId()
    val json: JSONObject
    try {
      json = JSONObject(payload)
      json.put("requestId", id)
    } catch (_: Exception) {
      return null
    }
    val body = json.toString()
    val waiter = Pending({ reply, msg -> msg.namespace == namespace && predicate(reply, msg) }, java.util.concurrent.CountDownLatch(1))
    pending[id] = waiter
    if (!send(namespace, body, destination)) {
      pending.remove(id)
      return null
    }
    return try {
      waiter.latch.await(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)
      waiter.message
    } finally {
      pending.remove(id)
    }
  }

  private fun readLoop(stream: DataInputStream) {
    try {
      while (!closed) {
        val header = ByteArray(4)
        stream.readFully(header)
        val length = CastProto.frameLength(header)
        if (length <= 0 || length > MAX_FRAME) throw IOException("bad frame length $length")
        val body = ByteArray(length)
        stream.readFully(body)
        val message = CastProto.decode(body) ?: continue
        if (message.namespace == CastProto.HEARTBEAT_NS) {
          if (message.payload.contains("PING")) send(CastProto.HEARTBEAT_NS, """{"type":"PONG"}""", message.source)
          continue
        }
        val json = try { JSONObject(message.payload) } catch (_: Exception) { null }
        if (json != null && json.has("requestId")) {
          val id = json.optInt("requestId", -1)
          val waiter = pending[id]
          if (waiter != null && waiter.predicate(json, message)) {
            waiter.message = message
            waiter.latch.countDown()
            continue
          }
        }
        for ((namespace, listener) in listeners) {
          if (namespace == message.namespace) listener(message)
        }
      }
    } catch (error: Exception) {
      if (!closed) Log.w(TAG, "reader stopped: ${error.message}")
    } finally {
      close()
      onClosed?.invoke()
    }
  }

  override fun close() {
    if (closed) return
    closed = true
    ping?.cancel(false)
    runCatching { socket.close() }
    pending.values.forEach { it.latch.countDown() }
  }
}
