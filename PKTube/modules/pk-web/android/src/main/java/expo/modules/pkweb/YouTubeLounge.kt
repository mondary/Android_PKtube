package expo.modules.pkweb

import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

/**
 * Minimal client for YouTube's Lounge HTTP protocol, used once a Cast session
 * to the YouTube receiver (`233637DE`) hands back its `screenId` on the
 * `urn:x-cast:com.google.youtube.mdx` channel, or a DIAL television publishes
 * it in its application state.
 */
internal class YouTubeLounge {
  companion object {
    private const val TOKEN_URL = "https://www.youtube.com/api/lounge/pairing/get_lounge_token_batch"
    private const val BIND_URL = "https://www.youtube.com/api/lounge/bc/bind"
    private const val ORIGIN = "https://www.youtube.com"
    private const val USER_AGENT =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 15_000
    private const val TOKEN_SAFETY_MARGIN_MS = 60_000L

    private val VIDEO_ID_RE = Regex("^[A-Za-z0-9_-]{6,20}$")
    private val MDX_TYPE_RE = Regex("\"type\"\\s*:\\s*\"mdxSessionStatus\"", RegexOption.IGNORE_CASE)
    private val SCREEN_ID_RE = Regex("\"screenId\"\\s*:\\s*\"([^\"]+)\"")
    private val LOUNGE_TOKEN_RE = Regex("\"loungeToken\"\\s*:\\s*\"([^\"]+)\"")
    private val EXPIRATION_RE = Regex("\"expiration\"\\s*:\\s*\"?(\\d+)\"?")
    private val SID_RE = Regex("\"c\"\\s*,\\s*\"([^\"]+)\"")
    private val GSESSION_RE = Regex("\"S\"\\s*,\\s*\"([^\"]+)\"")
    private val NOW_PLAYING_RE = Regex("\"nowPlaying\"\\s*,\\s*(\\{[^\\]]*\\})")

    fun isValidVideoId(videoId: String): Boolean = VIDEO_ID_RE.matches(videoId.trim())

    /** Extracts the TV screen id from a `urn:x-cast:com.google.youtube.mdx` message. */
    fun parseScreenId(mdxMessage: String): String? {
      if (!MDX_TYPE_RE.containsMatchIn(mdxMessage)) return null
      return SCREEN_ID_RE.find(mdxMessage)?.groupValues?.get(1)?.takeIf { it.isNotBlank() }
    }

    /** Extracts `(loungeToken, expirationEpochMs)` from `get_lounge_token_batch`. */
    fun parseLoungeToken(json: String): Pair<String, Long>? {
      val token = LOUNGE_TOKEN_RE.find(json)?.groupValues?.get(1)?.takeIf { it.isNotBlank() } ?: return null
      val expiration = EXPIRATION_RE.find(json)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
      return token to expiration
    }

    /** Extracts `(SID, gsessionid)` from a browser-channel `bc/bind` response. */
    fun parseBindSession(body: String): Pair<String, String>? {
      val sid = SID_RE.find(body)?.groupValues?.get(1)?.takeIf { it.isNotBlank() } ?: return null
      val gsession = GSESSION_RE.find(body)?.groupValues?.get(1)?.takeIf { it.isNotBlank() } ?: return null
      return sid to gsession
    }

    /** currentTime and duration (seconds) of the video the screen plays, from a bind reply. */
    fun parseNowPlaying(body: String): Pair<Double, Double>? {
      val json = NOW_PLAYING_RE.find(body)?.groupValues?.get(1) ?: return null
      val current = Regex("\"currentTime\"\\s*:\\s*\"?([0-9.]+)").find(json)?.groupValues?.get(1)?.toDoubleOrNull() ?: return null
      val duration = Regex("\"duration\"\\s*:\\s*\"?([0-9.]+)").find(json)?.groupValues?.get(1)?.toDoubleOrNull() ?: 0.0
      return current to duration
    }

    fun buildSetPlaylistForm(videoId: String, positionSec: Double, listId: String = ""): String {
      val cleanVideo = videoId.trim()
      val cleanList = listId.trim()
      val seconds = positionSec.toInt().coerceAtLeast(0).toString()
      val params = linkedMapOf(
        "videoId" to cleanVideo,
        "videoIds" to cleanVideo,
        "currentIndex" to if (cleanList.isBlank()) "0" else "-1",
        "currentTime" to seconds,
        "audioOnly" to "false",
      )
      if (cleanList.isNotBlank()) {
        params["listId"] = cleanList
      }
      return buildCommandForm("setPlaylist", params)
    }

    /** Note the double underscore on `req0__sc` vs single underscore on payload fields. */
    fun buildCommandForm(command: String, params: Map<String, String> = emptyMap()): String {
      val parts = mutableListOf(
        "count=1",
        "req0__sc=${encode(command)}",
      )
      for ((key, value) in params) {
        parts.add("req0_${encode(key)}=${encode(value)}")
      }
      return parts.joinToString("&")
    }

    private fun encode(value: String): String = URLEncoder.encode(value, "UTF-8")
  }

  /** Where the screen is, as far as YouTube's servers know. */
  class NowPlaying(val currentTime: Double, val duration: Double)

  private val clientId = "pktube" + UUID.randomUUID().toString().replace("-", "").take(20)
  private val lock = Any()
  private var cachedScreenId: String? = null
  private var loungeToken: String? = null
  private var tokenExpirationMs: Long = 0L
  private var sid: String? = null
  private var gsessionId: String? = null
  private var rid: Int = 1

  fun reset() {
    synchronized(lock) {
      cachedScreenId = null
      loungeToken = null
      tokenExpirationMs = 0L
      sid = null
      gsessionId = null
      rid = 1
    }
  }

  fun playVideo(screenId: String, videoId: String, positionSec: Double, listId: String = ""): Boolean {
    if (!isValidVideoId(videoId)) return false
    val form = buildSetPlaylistForm(videoId, positionSec, listId)
    synchronized(lock) {
      // A fresh bind ensures a clean queue and avoids stale SID errors when
      // starting a new video.
      return postCommandLocked(screenId, form, freshBind = true)
    }
  }

  fun sendCommand(screenId: String, command: String, params: Map<String, String> = emptyMap()): Boolean {
    val form = buildCommandForm(command, params)
    synchronized(lock) {
      return postCommandLocked(screenId, form, freshBind = false)
    }
  }

  /** Rebinds, which answers with the screen's current position. */
  fun nowPlaying(screenId: String): NowPlaying? {
    synchronized(lock) {
      val token = ensureTokenLocked(screenId, forceRefresh = false) ?: return null
      val (_, response) = post(bindUrl(token, 1), ByteArray(0), token)
      val parsed = parseBindSession(response) ?: return null
      sid = parsed.first
      gsessionId = parsed.second
      rid = 1
      return parseNowPlaying(response)?.let { NowPlaying(it.first, it.second) }
    }
  }

  private fun bindUrl(token: String, ridValue: Int): String = "$BIND_URL?CVER=1&RID=$ridValue&VER=8" +
    "&app=youtube-desktop" +
    "&device=REMOTE_CONTROL" +
    "&id=${encode(clientId)}" +
    "&name=PKTube" +
    "&pairing_type=cast" +
    "&mdx-version=3" +
    "&loungeIdToken=${encode(token)}"

  private fun postCommandLocked(screenId: String, formBody: String, freshBind: Boolean): Boolean {
    var forceToken = false
    for (attempt in 0 until 2) {
      val token = ensureTokenLocked(screenId, forceRefresh = forceToken) ?: return false
      if (freshBind || attempt > 0 || sid == null || gsessionId == null) {
        if (!bindLocked(token)) {
          forceToken = true
          continue
        }
      }
      val currentSid = sid ?: continue
      val currentGsession = gsessionId ?: continue
      val currentRid = ++rid
      val url = "$BIND_URL?CVER=1&RID=$currentRid&VER=8" +
        "&SID=${encode(currentSid)}" +
        "&gsessionid=${encode(currentGsession)}" +
        "&loungeIdToken=${encode(token)}"
      val (code, _) = post(url, formBody.toByteArray(Charsets.UTF_8), token)
      if (code in 200..299) return true
      // Expired SID/gsessionid or revoked token: re-bind (and refresh token on 401/403) once.
      sid = null
      gsessionId = null
      if (code == 401 || code == 403) forceToken = true
    }
    return false
  }

  private fun ensureTokenLocked(screenId: String, forceRefresh: Boolean): String? {
    val now = System.currentTimeMillis()
    val validCached = !forceRefresh &&
      cachedScreenId == screenId &&
      loungeToken != null &&
      (tokenExpirationMs == 0L || now + TOKEN_SAFETY_MARGIN_MS < tokenExpirationMs)
    if (validCached) return loungeToken

    val body = "screen_ids=${encode(screenId)}".toByteArray(Charsets.UTF_8)
    val (code, response) = post(TOKEN_URL, body, null)
    if (code !in 200..299) return null
    val (token, expiration) = parseLoungeToken(response) ?: return null
    cachedScreenId = screenId
    loungeToken = token
    tokenExpirationMs = expiration
    sid = null
    gsessionId = null
    return token
  }

  private fun bindLocked(token: String): Boolean {
    rid = 1
    val (code, response) = post(bindUrl(token, 1), ByteArray(0), token)
    if (code !in 200..299) return false
    val (parsedSid, parsedGsession) = parseBindSession(response) ?: return false
    sid = parsedSid
    gsessionId = parsedGsession
    return true
  }

  private fun post(url: String, body: ByteArray, loungeToken: String?): Pair<Int, String> {
    val connection = (URL(url).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = CONNECT_TIMEOUT_MS
      readTimeout = READ_TIMEOUT_MS
      setRequestProperty("Origin", ORIGIN)
      setRequestProperty("User-Agent", USER_AGENT)
      setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
      if (!loungeToken.isNullOrBlank()) {
        setRequestProperty("X-YouTube-LoungeId-Token", loungeToken)
      }
      // YouTube's bc/bind rejects empty POSTs that omit Content-Length.
      setFixedLengthStreamingMode(body.size)
    }
    return try {
      connection.outputStream.use { out ->
        if (body.isNotEmpty()) out.write(body)
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else (connection.errorStream ?: connection.inputStream)
      val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
      code to text
    } finally {
      connection.disconnect()
    }
  }
}
