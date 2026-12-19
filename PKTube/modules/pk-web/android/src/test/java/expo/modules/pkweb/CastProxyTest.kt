package expo.modules.pkweb

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CastProxyTest {
  @Test
  fun pairedTvLoadsRelativeDashChunksFromTheManifestDirectoryOnly() {
    val host = InetAddress.getByName("127.0.0.1")
    val upstream = MockWebServer()
    upstream.enqueue(MockResponse().setBody("<MPD/>"))
    upstream.enqueue(MockResponse().setBody("chunk"))
    upstream.start(host, 0)
    try {
      val original = "http://127.0.0.1:${upstream.port}/movie/index.mpd?token=own"
      val manifest = URL(CastProxy.publish(original, "", "", "session=local", host, privateStream = true))
      assertEquals("<MPD/>", manifest.readText())
      assertEquals("chunk", URL(manifest, "1080p/part.m4s").readText())
      assertEquals("/movie/index.mpd?token=own", upstream.takeRequest().path)
      val chunk = upstream.takeRequest()
      assertEquals("/movie/1080p/part.m4s", chunk.path)
      assertEquals("session=local", chunk.getHeader("Cookie"))
      val rejected = URL(manifest, "%2e%2e/account").openConnection() as HttpURLConnection
      assertEquals(404, rejected.responseCode)
      rejected.disconnect()
      assertEquals(2, upstream.requestCount)
    } finally {
      CastProxy.stop()
      upstream.shutdown()
    }
  }

  @Test
  fun playlistKeepsTheReceiverRouteAndSeekHeadersAcrossRedirects() {
    val host = InetAddress.getByName("127.0.0.1")
    val upstream = MockWebServer()
    upstream.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "/actual/stream.m3u8"))
    upstream.enqueue(MockResponse().setBody("#EXTM3U\n#EXTINF:4,\npart.ts\n"))
    upstream.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 4-6/7").setBody("456"))
    upstream.start(host, 0)
    try {
      val original = "http://127.0.0.1:${upstream.port}/index.m3u8"
      val link = CastProxy.publish(original, "https://player.test/", "PKTube", "session=local", host)
      val part = URL(link).readText().lines().first { it.startsWith("http") }
      assertTrue(part.startsWith("${link.substringBefore("/s/")}/s/"))
      val range = URL(part).openConnection() as HttpURLConnection
      range.setRequestProperty("Range", "bytes=4-6")
      assertEquals(206, range.responseCode)
      assertEquals("bytes 4-6/7", range.getHeaderField("Content-Range"))
      assertEquals("456", range.inputStream.bufferedReader().use { it.readText() })
      range.disconnect()
      upstream.takeRequest()
      upstream.takeRequest()
      val request = upstream.takeRequest()
      assertEquals("/actual/part.ts", request.path)
      assertEquals("session=local", request.getHeader("Cookie"))
      assertEquals("https://player.test/", request.getHeader("Referer"))
      assertEquals("bytes=4-6", request.getHeader("Range"))
    } finally {
      CastProxy.stop()
      upstream.shutdown()
    }
  }
}
