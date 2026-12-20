package expo.modules.pkweb

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.EOFException
import java.io.IOException
import java.io.Reader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

/** The receiving half of one YouTube Lounge BrowserChannel. */
internal class LoungeChannel {
  data class Pairing(val screenId: String, val name: String, val token: String)
  data class Subtitles(val language: String, val kind: String, val name: String, val vssId: String)

  data class State(
    val position: Double? = null,
    val duration: Double? = null,
    val playing: Boolean? = null,
    val buffering: Boolean? = null,
    val videoId: String? = null,
    val volume: Double? = null,
    val muted: Boolean? = null,
    val rate: Double? = null,
    val positionAt: Long = 0L,
    val rateAt: Long = 0L,
    val audioTrackId: String? = null,
    val playbackAt: Long = 0L,
    val subtitles: Subtitles? = null,
  )

  companion object {
    private const val ORIGIN = "https://www.youtube.com"
    private const val BASE = "$ORIGIN/api/lounge"
    private const val MAX_FRAME = 256 * 1024
    private const val USER_AGENT =
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    private val EMPTY = State()

    internal fun normalizeCode(code: String): String? {
      val digits = code.filterNot { it.isWhitespace() || it == '-' }
      return digits.takeIf { it.length == 12 && it.all { c -> c in '0'..'9' } }
    }

    private fun JSONObject.text(key: String) = (opt(key) as? String)?.trim()?.takeIf { it.isNotEmpty() }
    private fun JSONObject.number(key: String) = optDouble(key).takeIf { it.isFinite() && it >= 0 }

    internal fun parsePairing(body: String): Pairing? {
      val screen = try {
        JSONObject(body).optJSONObject("screen") ?: return null
      } catch (_: JSONException) {
        return null
      }
      return Pairing(
        screen.text("screenId") ?: return null,
        screen.text("name") ?: "YouTube",
        screen.text("loungeToken") ?: return null,
      )
    }

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
      instanceFollowRedirects = false
      useCaches = false
      connectTimeout = 10_000
      readTimeout = 15_000
      setRequestProperty("Origin", ORIGIN)
      setRequestProperty("User-Agent", USER_AGENT)
    }

    /** Blocking, like the Lounge token exchange. Call on the pairing worker. */
    fun pair(code: String): Pairing? {
      val digits = normalizeCode(code) ?: return null
      val form = "pairing_code=$digits".toByteArray()
      return try {
        val http = open("$BASE/pairing/get_screen")
        try {
          http.requestMethod = "POST"
          http.doOutput = true
          http.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
          http.setFixedLengthStreamingMode(form.size)
          http.outputStream.use { it.write(form) }
          if (http.responseCode != 200) return null
          http.inputStream.reader(Charsets.UTF_8).use { input ->
            val buffer = CharArray(16 * 1024)
            var size = 0
            while (size < buffer.size) {
              val n = input.read(buffer, size, buffer.size - size)
              if (n == -1) return parsePairing(String(buffer, 0, size))
              size += n
            }
            null
          }
        } finally {
          http.disconnect()
        }
      } catch (_: IOException) {
        null
      }
    }
  }

  @Volatile private var session: Session? = null
  val state: State get() = session?.takeIf { it.active }?.state ?: EMPTY
  val aid: Int get() = session?.aid?.coerceAtLeast(0) ?: 0
  val active: Boolean get() = session?.active == true

  @Synchronized
  fun start(token: String, sid: String, gsessionId: String, bindBody: String) {
    close()
    val next = Session()
    // Seed AID before the caller can send the first command. Only the GET runs asynchronously.
    try {
      next.read(bindBody.reader())
    } catch (_: IOException) {
      return
    }
    if (!next.active) return
    session = next
    next.listen(token, sid, gsessionId)
  }

  @Synchronized
  fun close() {
    val old = session
    session = null
    old?.cancel()
  }

  // A replaced listener can only ever publish to its own session.
  internal class Session(private val now: () -> Long = System::currentTimeMillis) {
    @Volatile var state = EMPTY
      private set
    @Volatile var aid = -1
      private set
    @Volatile var active = true
      private set
    @Volatile private var connection: HttpURLConnection? = null
    private var worker: Thread? = null

    fun cancel() {
      active = false
      worker?.interrupt()
      // Android may drain a socket during disconnect. Never do that on the caller's thread.
      val http = connection ?: return
      thread(isDaemon = true, name = "Lounge-close") { http.disconnect() }
    }

    fun listen(token: String, sid: String, gsessionId: String) {
      worker = thread(isDaemon = true, name = "Lounge-rpc") {
        try {
          fun encode(value: String) = URLEncoder.encode(value, "UTF-8")
          val url = "$BASE/bc/bind?RID=rpc&VER=8&v=2&CI=0&TYPE=xmlhttp" +
            "&app=youtube-desktop&device=REMOTE_CONTROL&name=PKTube" +
            "&SID=${encode(sid)}&gsessionid=${encode(gsessionId)}&loungeIdToken=${encode(token)}"
          var failures = 0
          while (active) {
            val before = aid
            try {
              val http = open("$url&AID=${aid.coerceAtLeast(0)}")
              connection = http
              try {
                if (!active) break
                http.readTimeout = 60_000 // BrowserChannel sends a noop about every 25s.
                http.setRequestProperty("X-YouTube-LoungeId-Token", token)
                when (http.responseCode) {
                  200 -> http.inputStream.bufferedReader(Charsets.UTF_8).use { read(it) }
                  in 500..599 -> Unit
                  else -> break // Expired SID/token: the command client must rebind.
                }
              } finally {
                connection = null
                http.disconnect()
              }
            } catch (_: IOException) {
              // A new GET resumes at the last complete event, including after a truncated frame.
            }
            if (!active) break
            if (aid != before) {
              failures = 0
            } else {
              if (++failures >= 3) break
              Thread.sleep(1_000L * failures)
            }
          }
        } catch (_: InterruptedException) {
          Thread.currentThread().interrupt()
        } finally {
          active = false
        }
      }
    }

    /** Frames are <length> LF JSON. Find the end structurally so raw bind arrays, embedded
     * newlines and non-ASCII names work regardless of byte vs character length accounting. */
    fun read(input: Reader) {
      val frame = StringBuilder()
      var depth = 0
      var quoted = false
      var escaped = false
      var prefix = 0
      while (active) {
        val next = input.read()
        if (next == -1) {
          if (depth != 0) throw EOFException()
          return
        }
        val c = next.toChar()
        if (depth == 0 && c != '[') {
          if (++prefix > 32 || !(c.isWhitespace() || c in '0'..'9')) throw IOException("Invalid Lounge frame")
          continue
        }
        if (frame.length >= MAX_FRAME) throw IOException("Oversize Lounge frame")
        frame.append(c)
        if (quoted) {
          when {
            escaped -> escaped = false
            c == '\\' -> escaped = true
            c == '"' -> quoted = false
          }
          continue
        }
        when (c) {
          '"' -> quoted = true
          '[', '{' -> if (++depth > 64) throw IOException("Nested Lounge frame")
          ']', '}' -> if (--depth == 0) {
            try {
              accept(JSONArray(frame.toString()))
            } catch (e: JSONException) {
              throw IOException("Invalid Lounge events", e)
            }
            frame.setLength(0)
            prefix = 0
          }
        }
      }
    }

    private fun accept(events: JSONArray) {
      for (i in 0 until events.length()) {
        val entry = events.optJSONArray(i) ?: continue
        val id = entry.optInt(0, -1)
        if (id <= aid) continue // A resumed GET may replay the last frame.
        val event = entry.optJSONArray(1) ?: continue
        val name = event.optString(0)
        val data = event.optJSONObject(1)
        when (name) {
          "stop", "close", "loungeScreenDisconnected" -> active = false
          "onVolumeChanged" -> if (data != null) state = state.withVolume(data)
          "onAudioTrackChanged" -> if (data != null && (data.text("videoId") ?: state.videoId) == state.videoId) {
            data.text("audioTrackId")?.let { state = state.copy(audioTrackId = it) }
          }
          "onSubtitlesTrackChanged" -> if (data != null && (data.text("videoId") ?: state.videoId) == state.videoId) {
            state = state.copy(subtitles = Subtitles(
              data.text("languageCode") ?: data.text("sourceLanguageCode").orEmpty(),
              data.text("kind").orEmpty(), data.text("trackName").orEmpty(), data.text("vss_id").orEmpty(),
            ))
          }
          "nowPlaying", "onStateChange", "onPlaybackSpeedChanged" ->
            if (data != null) playback(name, data)
        }
        aid = id // Includes handshake, unknown events and heartbeats.
        if (!active) return
      }
    }

    private fun State.withVolume(data: JSONObject): State {
      if (!data.has("volume") && !data.has("muted")) return this
      val percent = data.number("volume")?.takeIf { it in 0.0..100.0 }
      return copy(volume = percent?.div(100) ?: volume, muted = when (data.optString("muted")) {
        "true", "1" -> true
        "false", "0" -> false
        else -> muted
      })
    }

    private fun playback(name: String, data: JSONObject) {
      val video = data.text("videoId")
      val status = data.optString("state").lowercase()
      val idle = name == "nowPlaying" && video == null &&
        (data.has("videoId") || status == "-1" || (!data.has("currentTime") && status.isEmpty()))
      val current = state.withVolume(data)
      val previous = if (idle || (video != null && video != current.videoId)) {
        State(videoId = video, volume = current.volume, muted = current.muted)
      } else current
      if (idle) {
        state = previous
        return
      }
      val isPlaying = when (status) {
        "1", "playing" -> true
        "-1", "0", "2", "3", "5", "1081", "1082", "paused", "ended", "buffering", "cued" -> false
        else -> null
      }
      val playing = isPlaying ?: previous.playing
      val buffering = if (isPlaying == null) previous.buffering else status == "3" || status == "buffering"
      val sampleRate = (data.number("playbackSpeed") ?: data.number("playbackRate"))?.takeIf { it > 0 }
      val rate = sampleRate ?: previous.rate
      val duration = data.number("duration")?.takeIf { it > 0 } ?: previous.duration
      val time = now()
      var position = data.number("currentTime")
      var at = time
      if (position == null) {
        position = previous.position
        if (playing == previous.playing && buffering == previous.buffering && rate == previous.rate) {
          at = previous.positionAt
        } else if (position != null && previous.playing == true && previous.buffering != true) {
          // Anchor a transition at the OLD speed. Never project through a long gap or clock jump.
          val elapsed = time - previous.positionAt
          position = if (elapsed in 0L..60_000L) position + elapsed / 1000.0 * (previous.rate ?: 1.0) else null
        }
      }
      state = previous.copy(
        position = if (duration != null) position?.coerceAtMost(duration) else position,
        positionAt = if (position != null) at else 0,
        duration = duration, playing = playing, buffering = buffering, rate = rate,
        rateAt = if (sampleRate != null) time else previous.rateAt,
        playbackAt = if (isPlaying != null) time else previous.playbackAt,
        audioTrackId = data.text("audioTrackId") ?: previous.audioTrackId,
      )
    }
  }
}
