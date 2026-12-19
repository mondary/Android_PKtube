package expo.modules.pkweb

import android.util.Log
import java.io.BufferedInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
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

  private class Source(val url: String, val headers: Map<String, String>, val endpoint: String)
  // Only live playlists rotate segments. VOD playlists need every segment, including
  // the first one when the user seeks back in a long movie.
  private val sources = mutableMapOf<String, Source>()
  private val liveSegments = object : LinkedHashMap<String, Source>() {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Source>): Boolean = size > 4096
  }
  private val clients = ConcurrentHashMap.newKeySet<Socket>()
  private val pool = Executors.newFixedThreadPool(8)
  @Volatile private var server: ServerSocket? = null
  private var root: Pair<String, Source>? = null

  private fun start(address: InetAddress, peer: InetAddress?): ServerSocket? {
    return try {
      val socket = ServerSocket().apply {
        reuseAddress = true
        bind(InetSocketAddress(address, 0), 8)
      }
      server = socket
      val thread = Thread({
        while (!socket.isClosed) {
          val client = try { socket.accept() } catch (_: Exception) { break }
          if (peer != null && client.inetAddress != peer) { client.close(); continue }
          clients.add(client)
          pool.execute {
            try { client.use { if (server === socket) handle(it) } }
            finally { clients.remove(client) }
          }
        }
      }, "cast-proxy")
      thread.isDaemon = true
      thread.start()
      socket
    } catch (error: Exception) {
      Log.w(TAG, "server failed: ${error.message}")
      null
    }
  }

  fun stop() {
    runCatching { server?.close() }
    server = null
    clients.forEach { runCatching { it.close() } }
    synchronized(sources) {
      root = null
      sources.clear()
      liveSegments.clear()
    }
  }

  /**
   * Registers [url] with the headers its page would send and answers the URL
   * the television should load: the proxy itself when it can be reached, the
   * original URL otherwise.
   */
  fun publish(url: String, referer: String, userAgent: String, cookies: String, receiver: InetAddress, privateStream: Boolean = false): String {
    // Ask the routing table, not the first interface (often mobile data or a VPN).
    val local = runCatching {
      DatagramSocket().use { socket -> socket.connect(receiver, 8009); socket.localAddress }
    }.getOrNull()?.takeUnless { it.isAnyLocalAddress || it.isLinkLocalAddress } ?: return url
    val ip = local.hostAddress?.substringBefore('%') ?: return url
    val host = if (ip.contains(':')) "[$ip]" else ip
    val socket = start(local, if (privateStream) receiver else null) ?: return url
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
    val rootUrl = proxied(Source(url, headers, "http://$host:${socket.localPort}"), initial = true)
    return if (url.substringBefore('?').substringBefore('#').endsWith(".mpd", true)) "$rootUrl/manifest.mpd" else rootUrl
  }

  private fun proxied(source: Source, initial: Boolean = false, live: Boolean = false): String {
    val id = UUID.randomUUID().toString()
    synchronized(sources) {
      if (initial) root = id to source
      else if (root?.second?.endpoint == source.endpoint) {
        if (live) liveSegments[id] = source else sources[id] = source
      }
    }
    return "${source.endpoint}/s/$id"
  }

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
      val source = synchronized(sources) { root?.takeIf { it.first == id }?.second ?: sources[id] ?: liveSegments[id] }
      if (source == null) {
        respond(client.getOutputStream(), 404, "text/plain", "Unknown stream".toByteArray())
        return
      }
      if (method.equals("OPTIONS", ignoreCase = true)) {
        respond(client.getOutputStream(), 204, "text/plain", ByteArray(0))
        return
      }
      if (method != "GET" && method != "HEAD") {
        respond(client.getOutputStream(), 405, "text/plain", ByteArray(0))
        return
      }
      val suffix = path.substringAfter("/s/$id/", "")
      val requested = if (suffix.isBlank() || suffix == "manifest.mpd") source else {
        // Relative DASH segments must stay below the manifest's own directory:
        // never turn a receiver request into an authenticated fetch on another site.
        val base = URL(URL(source.url), "./")
        val segment = URL(base, suffix)
        val decoded = segment.toURI().path
        if (!source.url.substringBefore('?').substringBefore('#').endsWith(".mpd", true) ||
          segment.protocol != base.protocol || segment.authority != base.authority ||
          !decoded.startsWith(base.toURI().path) || decoded.contains('\\') || ".." in decoded.split('/')) {
          respond(client.getOutputStream(), 404, "text/plain", ByteArray(0))
          return
        }
        Source(segment.toString(), source.headers, source.endpoint)
      }
      serve(requested, range, client.getOutputStream(), method)
    } catch (error: Exception) {
      Log.w(TAG, "request failed: ${error.message}")
      runCatching { client.close() }
    }
  }

  private fun serve(source: Source, range: String?, out: OutputStream, method: String) {
    val connection = (URL(source.url).openConnection() as HttpURLConnection).apply {
      requestMethod = method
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
      val body = if (method == "GET" && isPlaylist(source.url, contentType, streaming)) {
        val text = streaming.bufferedReader().use { it.readText() }
        rewritePlaylist(text, source, connection.url).toByteArray()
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
  private fun rewritePlaylist(text: String, source: Source, base: URL): String {
    val live = text.contains("#EXTINF:") && !text.contains("#EXT-X-ENDLIST")
    val origin = URL(source.url).host
    fun proxiedUri(uri: String): String {
      if (uri.isBlank() || uri.startsWith("data:")) return uri
      val absolute = runCatching { URL(base, uri) }.getOrNull() ?: return uri
      if (absolute.protocol != "https" && absolute.protocol != "http") return uri
      val headers = if (origin == absolute.host) source.headers else source.headers - "Cookie"
      return proxied(Source(absolute.toString(), headers, source.endpoint), live = live)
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
      "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\n" +
      "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nConnection: close\r\n\r\n"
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
