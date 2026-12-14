package expo.modules.pkweb

import java.net.HttpURLConnection
import java.net.URL

/**
 * DIAL client for the YouTube application of a television (VIDAA, Tizen,
 * webOS and other DIAL-only sets): launch, state and stop, plus the screen id
 * the YouTube app publishes once it runs.
 */
internal class DialClient(private val appsUrl: String) {
  companion object {
    // DIAL servers only accept state-changing requests from the YouTube origin.
    const val ORIGIN = "https://www.youtube.com"
    const val USER_AGENT =
      "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    class State(val running: Boolean, val screenId: String?)

    /** running from <state>, and the screen id YouTube publishes in additionalData. */
    fun parseState(xml: String): State {
      val state = Regex("<state>([^<]+)</state>").find(xml)?.groupValues?.get(1)?.trim().orEmpty()
      val screenId = Regex("<screenId>([^<]+)</screenId>").find(xml)?.groupValues?.get(1)?.trim()
        ?.takeIf { it.isNotBlank() }
      return State(state.equals("running", ignoreCase = true), screenId)
    }
  }

  private val base = appsUrl.trimEnd('/')

  private fun open(path: String, method: String, body: ByteArray? = null): Pair<Int, String> {
    val connection = URL(base + path).openConnection() as HttpURLConnection
    connection.requestMethod = method
    connection.connectTimeout = 5_000
    connection.readTimeout = 8_000
    connection.setRequestProperty("Origin", ORIGIN)
    connection.setRequestProperty("User-Agent", USER_AGENT)
    connection.setRequestProperty("Content-Type", "text/plain; charset=\"utf-8\"")
    try {
      if (body != null) {
        connection.doOutput = true
        connection.setFixedLengthStreamingMode(body.size)
        connection.outputStream.use { it.write(body) }
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
      return code to text
    } finally {
      connection.disconnect()
    }
  }

  /** True when the television lists YouTube among its DIAL applications. */
  fun hasYouTube(): Boolean = runCatching { open("/YouTube", "GET").first in 200..399 }.getOrDefault(false)

  fun state(): State? = runCatching {
    val (code, xml) = open("/YouTube", "GET")
    if (code in 200..399) parseState(xml) else null
  }.getOrNull()

  /** Starts YouTube on the television (an empty POST to the application resource). */
  fun launch(): Boolean = runCatching { open("/YouTube", "POST", ByteArray(0)).first in 200..299 }.getOrDefault(false)

  fun stop() {
    runCatching { open("/YouTube/run", "DELETE") }
    runCatching { open("/YouTube", "DELETE") }
  }
}
