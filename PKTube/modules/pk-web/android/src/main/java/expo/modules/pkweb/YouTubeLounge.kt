package expo.modules.pkweb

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

    fun audioParams(videoId: String, trackId: String) = mapOf("videoId" to videoId, "audioTrackId" to trackId)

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

  val channel = LoungeChannel()

  private val clientId = "pktube" + UUID.randomUUID().toString().replace("-", "").take(20)
  private var cachedScreenId: String? = null
  private var loungeToken: String? = null
  private var tokenExpirationMs: Long = 0L
  private var sid: String? = null
  private var gsessionId: String? = null
  private var rid: Int = 1

  // PKCast serializes the forward channel; the back-channel reads events independently.
  fun pair(code: String): String? {
    val pairing = LoungeChannel.pair(code) ?: return null
    cachedScreenId = pairing.screenId
    loungeToken = pairing.token.ifBlank { null }
    return pairing.name
  }

  fun playVideo(screenId: String?, videoId: String, positionSec: Double, listId: String = ""): Boolean {
    if (!isValidVideoId(videoId)) return false
    val screen = screenId ?: cachedScreenId ?: return false
    return postCommand(screen, buildSetPlaylistForm(videoId, positionSec, listId))
  }

  fun sendCommand(command: String, params: Map<String, String> = emptyMap()): Boolean {
    return postCommand(cachedScreenId ?: return false, buildCommandForm(command, params))
  }

  private fun commandUrl(token: String, ridValue: Int): String = "$BIND_URL?RID=$ridValue&VER=8&v=2" +
    "&app=youtube-desktop&device=REMOTE_CONTROL&name=PKTube&AID=${channel.aid}&loungeIdToken=${encode(token)}"

  private fun postCommand(screenId: String, formBody: String): Boolean {
    var forceToken = false
    for (attempt in 0 until 2) {
      val token = ensureToken(screenId, forceRefresh = forceToken) ?: return false
      if (attempt > 0 || sid == null || gsessionId == null || !channel.active) {
        if (!bind(token)) {
          forceToken = true
          continue
        }
      }
      val currentSid = sid ?: continue
      val currentGsession = gsessionId ?: continue
      val currentRid = ++rid
      val url = commandUrl(token, currentRid) +
        "&SID=${encode(currentSid)}&gsessionid=${encode(currentGsession)}"
      val (code, _) = post(url, "$formBody&ofs=${currentRid - 1}".toByteArray(Charsets.UTF_8), token)
      if (code in 200..299) return true
      // Expired SID/gsessionid or revoked token: re-bind (and refresh token on 401/403) once.
      sid = null
      gsessionId = null
      if (code == 401 || code == 403) forceToken = true
    }
    return false
  }

  private fun ensureToken(screenId: String, forceRefresh: Boolean): String? {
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

  private fun bind(token: String): Boolean {
    rid = 1
    val body = "app=web&mdx-version=3&name=PKTube&id=${encode(clientId)}&device=REMOTE_CONTROL" +
      "&capabilities=que,dsdtr,atp,vsp&magnaKey=cloudPairedDevice&ui=false&loungeIdToken=${encode(token)}"
    val (code, response) = post("$BIND_URL?RID=1&VER=8&CVER=1&auth_failure_option=send_error", body.toByteArray(), token)
    if (code !in 200..299) return false
    val (parsedSid, parsedGsession) = parseBindSession(response) ?: return false
    sid = parsedSid
    gsessionId = parsedGsession
    channel.start(token, parsedSid, parsedGsession, response)
    return channel.active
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
      setFixedLengthStreamingMode(body.size)
    }
    return try {
      connection.outputStream.use { out ->
        if (body.isNotEmpty()) out.write(body)
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
      code to text
    } finally {
      connection.disconnect()
    }
  }
}
