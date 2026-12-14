package expo.modules.pkweb

import android.util.Log
import java.io.BufferedInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * A small HTTP server on the phone that hands the television the stream it
 * cannot fetch by itself: the source often wants the page's Referer, its user
 * agent or its cookies, which a receiver never sends, and HLS needs CORS.
 *
 * Everything the television asks for goes through `/s/<id>`; an HLS playlist is
 * rewritten on the fly so its variants, segments, keys and init sections are
 * served here too. Range requests are passed through, so seeking works.
 */
internal object CastProxy {
  private const val TAG = "CastProxy"
  private const val USER_AGENT =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

  private class Source(val url: String, val headers: Map<String, String>)

  private val sources = ConcurrentHashMap<String, Source>()
  private val pool = Executors.newCachedThreadPool()
  private var server: ServerSocket? = null
  private var port = 0

  /**
   * The address a television on the same network can reach. A device found over
   * IPv6 (some boxes only publish AAAA records) gets an IPv6 URL, or the stream
   * would point at an address it never uses.
   */
  fun localIp(preferIpv6: Boolean = false): String? {
    val interfaces = runCatching {
      NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
    }.getOrDefault(emptyList())
    fun addresses(match: (java.net.InetAddress) -> Boolean): List<java.net.InetAddress> =
      interfaces.flatMap { iface -> iface.inetAddresses.toList() }.filter(match)
    if (preferIpv6) {
      addresses { it is java.net.Inet6Address && !it.isLinkLocalAddress && !it.isLoopbackAddress && !it.isAnyLocalAddress }
        .firstOrNull()?.let { return it.hostAddress?.substringBefore('%') }
    }
    addresses { it is Inet4Address && it.isSiteLocalAddress }.firstOrNull()?.let { return it.hostAddress }
    addresses { it is java.net.Inet6Address && !it.isLinkLocalAddress && !it.isLoopbackAddress }
      .firstOrNull()?.let { return it.hostAddress?.substringBefore('%') }
    return null
  }

  private fun start(): Boolean {
    if (server?.isClosed == false) return true
    return try {
      val socket = ServerSocket().apply {
        reuseAddress = true
        bind(InetSocketAddress(0), 8)
      }
      server = socket
      port = socket.localPort
      val thread = Thread({
        while (!socket.isClosed) {
          val client = try { socket.accept() } catch (_: Exception) { break }
          pool.execute { handle(client) }
        }
      }, "cast-proxy")
      thread.isDaemon = true
      thread.start()
      true
    } catch (error: Exception) {
      Log.w(TAG, "server failed: ${error.message}")
      false
    }
  }

  fun stop() {
    runCatching { server?.close() }
    server = null
    sources.clear()
  }

  /**
   * Registers [url] with the headers its page would send and answers the URL
   * the television should load: the proxy itself when it can be reached, the
   * original URL otherwise.
   */
  fun publish(url: String, referer: String, userAgent: String, cookies: String, preferIpv6: Boolean = false): String {
    val headers = buildMap {
      if (referer.startsWith("http://") || referer.startsWith("https://")) {
        put("Referer", referer)
        runCatching { java.net.URI(referer) }.getOrNull()?.rawAuthority?.let { authority ->
          runCatching { java.net.URI(referer).scheme }.getOrNull()?.let { put("Origin", "$it://$authority") }
        }
      }
      if (userAgent.isNotBlank()) put("User-Agent", userAgent) else put("User-Agent", USER_AGENT)
      if (cookies.isNotBlank()) put("Cookie", cookies)
    }
    if (!start()) return url
    val ip = localIp(preferIpv6) ?: return url
    // An IPv6 literal needs its brackets in a URL.
    val host = if (ip.contains(':')) "[$ip]" else ip
    return proxied(url, headers, host)
  }

  private fun register(url: String, headers: Map<String, String>): String {
    val id = UUID.randomUUID().toString().replace("-", "")
    sources[id] = Source(url, headers)
    return id
  }

  private fun proxied(url: String, headers: Map<String, String>, host: String = localIp() ?: "127.0.0.1"): String =
    "http://$host:$port/s/${register(url, headers)}"

  private fun handle(client: Socket) {
    try {
      client.soTimeout = 15_000
      val input = BufferedInputStream(client.getInputStream())
      val requestLine = readLine(input) ?: return
      val parts = requestLine.split(' ')
      if (parts.size < 2) return
      val method = parts[0]
      val path = parts[1]
      var range: String? = null
      while (true) {
        val line = readLine(input) ?: break
        if (line.isEmpty()) break
        if (line.substringBefore(':').equals("Range", ignoreCase = true)) range = line.substringAfter(':').trim()
      }
      val id = path.substringAfter("/s/", "").substringBefore('/').substringBefore('?')
      val source = sources[id]
      if (source == null) {
        respond(client.getOutputStream(), 404, "text/plain", "Unknown stream".toByteArray())
        return
      }
      if (method.equals("OPTIONS", ignoreCase = true)) {
        respond(client.getOutputStream(), 204, "text/plain", ByteArray(0))
        return
      }
      serve(source, range, client.getOutputStream())
    } catch (error: Exception) {
      Log.w(TAG, "request failed: ${error.message}")
      runCatching { client.close() }
    }
  }

  private fun serve(source: Source, range: String?, out: OutputStream) {
    val connection = (URL(source.url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 12_000
      readTimeout = 30_000
      instanceFollowRedirects = true
      setRequestProperty("Accept", "*/*")
      source.headers.forEach { (key, value) -> setRequestProperty(key, value) }
      range?.let { setRequestProperty("Range", it) }
    }
    try {
      val code = connection.responseCode
      if (code !in 200..299 && code != 206) {
        respond(out, code.coerceAtLeast(400), "text/plain", "Upstream $code".toByteArray())
        return
      }
      val contentType = connection.contentType?.substringBefore(';')?.trim().orEmpty()
      val streaming = connection.inputStream
      val body = if (isPlaylist(source.url, contentType, streaming)) {
        val text = streaming.bufferedReader().use { it.readText() }
        rewritePlaylist(text, source).toByteArray()
      } else null
      val length = body?.size?.toLong() ?: connection.contentLengthLong
      val status = if (body != null) 200 else code
      val upstreamRange = connection.getHeaderField("Content-Range")
      val head = buildString {
        append("HTTP/1.1 $status ${if (status == 206) "Partial Content" else "OK"}\r\n")
        append("Content-Type: ${if (body != null) "application/vnd.apple.mpegurl" else contentType.ifBlank { "application/octet-stream" }}\r\n")
        if (length >= 0) append("Content-Length: $length\r\n")
        // Ranges are the receiver's way of seeking a progressive file: the
        // upstream answer is what it must see.
        if (!upstreamRange.isNullOrBlank()) append("Content-Range: $upstreamRange\r\n")
        append("Accept-Ranges: bytes\r\n")
        append("Access-Control-Allow-Origin: *\r\n")
        append("Access-Control-Allow-Headers: *\r\n")
        append("Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n")
        append("Connection: close\r\n\r\n")
      }
      out.write(head.toByteArray(Charsets.US_ASCII))
      if (body != null) {
        out.write(body)
      } else if (connection.requestMethod != "HEAD") {
        copy(streaming, out)
      }
      out.flush()
    } finally {
      connection.disconnect()
      runCatching { out.close() }
    }
  }

  private fun isPlaylist(url: String, contentType: String, input: InputStream): Boolean {
    val path = url.substringBefore('?').substringBefore('#').lowercase()
    if (contentType.contains("mpegurl", ignoreCase = true) || contentType.contains("m3u", ignoreCase = true)) return true
    if (path.endsWith(".m3u8")) return true
    if (path.endsWith(".mp4") || path.endsWith(".mpd") || path.endsWith(".ts") || path.endsWith(".m4s")) return false
    // Unknown extension: look at the first bytes without consuming them.
    if (!input.markSupported()) return false
    input.mark(16)
    val head = ByteArray(7)
    val read = input.read(head)
    input.reset()
    return read == 7 && String(head, Charsets.US_ASCII) == "#EXTM3U"
  }

  /**
   * Makes every URI of the playlist absolute and served here: variants,
   * segments, encryption keys and init sections all inherit the source headers.
   */
  private fun rewritePlaylist(text: String, source: Source): String {
    val base = source.url
    fun proxiedUri(uri: String): String {
      if (uri.isBlank() || uri.startsWith("data:")) return uri
      val absolute = runCatching { URL(URL(base), uri).toString() }.getOrNull() ?: return uri
      return proxied(absolute, source.headers)
    }
    return text.lineSequence().joinToString("\n") { line ->
      val trimmed = line.trim()
      when {
        trimmed.isEmpty() -> line
        trimmed.startsWith("#") -> Regex("URI=\"([^\"]+)\"").replace(line) { match ->
          "URI=\"" + proxiedUri(match.groupValues[1]) + "\""
        }
        else -> proxiedUri(trimmed)
      }
    }
  }

  private fun copy(input: InputStream, out: OutputStream) {
    val buffer = ByteArray(64 * 1024)
    while (true) {
      val read = input.read(buffer)
      if (read <= 0) break
      out.write(buffer, 0, read)
    }
  }

  private fun respond(out: OutputStream, code: Int, mime: String, body: ByteArray) {
    val head = "HTTP/1.1 $code ${if (code == 204) "No Content" else "Error"}\r\n" +
      "Content-Type: $mime\r\nContent-Length: ${body.size}\r\n" +
      "Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
    runCatching {
      out.write(head.toByteArray(Charsets.US_ASCII))
      out.write(body)
      out.flush()
      out.close()
    }
  }

  private fun readLine(input: InputStream): String? {
    val builder = StringBuilder()
    while (true) {
      val byte = input.read()
      if (byte < 0) return if (builder.isEmpty()) null else builder.toString()
      if (byte == '\n'.code) return builder.toString().trimEnd('\r')
      builder.append(byte.toChar())
      if (builder.length > 8192) return null
    }
  }
}
