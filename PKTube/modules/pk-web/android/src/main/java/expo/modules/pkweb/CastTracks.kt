package expo.modules.pkweb

import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** One source, two independent menus. Only Cast uses a single array of numeric IDs for both. */
internal class CastTracks(
  val videoId: String = "",
  phone: JSONObject = JSONObject(),
  private val preferFrench: Boolean = phone.optBoolean("preferFrench", true),
) {
  private data class Track(
    val id: String, val name: String, val language: String,
    val original: Boolean = false, val autoDubbed: Boolean = false,
    val kind: String = "", val trackName: String = "", val vssId: String = "", val languageName: String = "",
  ) {
    fun toMap() = mapOf("id" to id, "name" to name, "original" to original, "autoDubbed" to autoDubbed)
  }

  private class Menu(val text: Boolean) {
    var tracks = emptyList<Track>()
      private set
    private var choices = emptyList<Map<String, Any>>()
    var numbers = emptyMap<Long, Track>()
    var reported: String? = null
      private set
    var requested: String? = null

    fun replace(list: List<Track>) {
      if (list == tracks) return
      tracks = list
      choices = list.map { it.toMap() }
      if (!contains(reported)) reported = null
      if (!contains(requested)) requested = null
    }

    fun contains(id: String?) = id != null && ((text && id.isEmpty()) || tracks.any { it.id == id })

    fun read(menu: JSONObject, youtube: Boolean) {
      val list = menu.optJSONArray("tracks") ?: return
      val options = buildList {
        for (i in 0 until minOf(200, list.length())) {
          val item = list.optJSONObject(i) ?: continue
          val id = item.opt("id") as? String ?: continue
          if (id.length !in 1..80 || (youtube && !text && (!VOICE.matches(id) || id == "und"))) continue
          val language = if (text) item.optString("languageCode").take(40) else id.substringBefore('.')
          add(Track(id, item.optString("name").take(100).ifBlank { id }, language,
            item.optBoolean("original"), item.optBoolean("autoDubbed"), item.optString("kind").take(16),
            item.optString("trackName").take(80), item.optString("vssId").take(80), item.optString("languageName").take(80)))
        }
      }
      replace(options.distinctBy { it.id })
    }

    fun report(id: String?) {
      if (!contains(id)) return
      reported = id
      if (id == requested) requested = null
    }

    fun putStatus(dest: MutableMap<String, Any>) {
      if (choices.isNotEmpty()) dest[if (text) "subtitleTracks" else "audioTracks"] = choices
      reported?.let { dest[if (text) "subtitleTrackId" else "audioTrackId"] = it }
      requested?.let { dest[if (text) "requestedSubtitleId" else "requestedAudioId"] = it }
    }
  }

  private val youtube = videoId.isNotBlank()
  private val phoneId = phone.optString("currentId")
  private val audio = Menu(false).apply { read(phone, youtube) }
  private val subtitles = Menu(true).apply { phone.optJSONObject("captions")?.let { read(it, youtube) } }
  private val menus = listOf(audio, subtitles)
  private var attempted = false
  private var activeIds = emptyList<Long>()
  private var sessionId = -1
  private var lastCaption: LoungeChannel.Subtitles? = null
  private var lastVoice: String? = null

  fun next(id: String) = CastTracks(id, preferFrench = preferFrench)
  private fun menu(text: Boolean) = if (text) subtitles else audio

  fun updateBox(state: JSONObject) {
    for (menu in menus) {
      val info = state.optJSONObject(if (menu.text) "subtitles" else "audio") ?: continue
      menu.read(info, youtube)
      menu.report(info.opt("currentId") as? String)
    }
  }

  fun updateLounge(state: LoungeChannel.State) {
    if (state.videoId != videoId) return
    if (state.audioTrackId != lastVoice) {
      lastVoice = state.audioTrackId
      audio.report(lastVoice)
    }
    val event = state.subtitles ?: return
    if (lastCaption === event) return
    lastCaption = event
    if (event.language.isEmpty() && event.vssId.isEmpty()) return subtitles.report("")
    val byLanguage = subtitles.tracks.filter { it.language.equals(event.language, true) }
    val track = subtitles.tracks.firstOrNull { event.vssId.isNotEmpty() && (it.vssId == event.vssId || it.id == event.vssId) }
      ?: byLanguage.singleOrNull { it.kind == event.kind && it.trackName == event.name }
      ?: byLanguage.singleOrNull()
    subtitles.report(track?.id)
  }

  /** A Cast status can omit media or activeTrackIds independently. Never carry IDs to a new session. */
  fun updateMedia(entry: JSONObject) {
    val session = entry.optInt("mediaSessionId", sessionId)
    if (sessionId != session) {
      sessionId = session
      activeIds = emptyList()
      for (menu in menus) {
        menu.numbers = emptyMap()
        menu.replace(menu.tracks.filterNot { it.id.startsWith("cast:") })
      }
    }
    val list = entry.optJSONObject("media")?.optJSONArray("tracks")
    if (list != null) {
      for (menu in menus) {
        val type = if (menu.text) "TEXT" else "AUDIO"
        val numbers = mutableMapOf<Long, Track>()
        val base = menu.tracks.filterNot { it.id.startsWith("cast:") }
        for (i in 0 until minOf(256, list.length())) {
          val item = list.optJSONObject(i) ?: continue
          if (item.optString("type") != type) continue
          if (menu.text && item.optString("subtype") in listOf("CHAPTERS", "METADATA", "DESCRIPTIONS")) continue
          val number = item.optLong("trackId", -1).takeIf { it >= 0 } ?: continue
          val language = item.optString("language").take(40)
          val custom = item.optJSONObject("customData")
          val key = if (menu.text) custom?.optString("vss_id") else custom?.optString("audioTrackId")
          val match = if (!key.isNullOrBlank()) base.firstOrNull { it.id == key || it.vssId == key }
            else base.singleOrNull { language.isNotBlank() && it.language.equals(language, true) }
          if (match != null && match !in numbers.values) {
            numbers[number] = match
          } else {
            val id = key?.takeIf { youtube && !menu.text && VOICE.matches(it) && it != "und" && match == null } ?: "cast:$number"
            val name = item.optString("name").take(100).ifBlank {
              Locale.forLanguageTag(language).displayName.ifBlank { language.ifBlank { "#$number" } }
            }
            numbers[number] = Track(id, name, language, original = id.endsWith(".4"), autoDubbed = id.endsWith(".10"))
          }
        }
        menu.numbers = numbers
        menu.replace((base + numbers.values).distinctBy { it.id })
      }
    }
    val ids = entry.optJSONArray("activeTrackIds")
    if (ids != null) activeIds = (0 until ids.length()).mapNotNull { i -> ids.optLong(i, -1).takeIf { it >= 0 } }
    if (ids != null || list != null) for (menu in menus) {
      val selected = activeIds.firstNotNullOfOrNull { menu.numbers[it] }
      if (selected != null) menu.report(selected.id)
      else if (ids != null && menu.text && menu.numbers.isNotEmpty()) menu.report("")
    }
  }

  fun castSelection(text: Boolean, id: String): JSONArray? {
    val numbers = menu(text).numbers
    if (numbers.isEmpty()) return null
    val number = if (text && id.isEmpty()) null else numbers.entries.firstOrNull { it.value.id == id }?.key ?: return null
    val selection = JSONArray()
    for (current in activeIds) if (current !in numbers) selection.put(current)
    if (number != null) selection.put(number)
    return selection
  }

  fun confirmed(text: Boolean, id: String) = menu(text).reported == id

  fun loungeParams(text: Boolean, id: String): Map<String, String>? {
    if (!youtube || id.startsWith("cast:")) return null
    if (text && id.isEmpty()) return mapOf("videoId" to videoId, "languageCode" to "")
    val track = menu(text).tracks.firstOrNull { it.id == id } ?: return null
    if (!text) return YouTubeLounge.audioParams(videoId, id)
    if (track.language.isBlank()) return null
    return buildMap {
      put("videoId", videoId); put("languageCode", track.language); put("sourceLanguageCode", track.language)
      put("languageName", track.languageName.ifBlank { track.name })
      put("trackName", track.trackName); put("kind", track.kind)
      if (track.vssId.isNotEmpty() || '~' !in track.id) put("vss_id", track.vssId.ifBlank { track.id })
    }
  }

  fun preferredId(): String? {
    val tracks = audio.tracks
    val french = if (preferFrench) tracks.filter { it.language.substringBefore('-').substringBefore('_').equals("fr", true) }
      else emptyList()
    val target = french.firstOrNull { it.original } ?: french.firstOrNull { it.id == phoneId }
      ?: french.firstOrNull { !it.autoDubbed } ?: french.firstOrNull() ?: tracks.firstOrNull { it.id == phoneId }
      ?: tracks.firstOrNull { it.original }
    return target?.id
  }

  fun initial(): String? {
    if (!youtube || attempted) return null
    val target = preferredId() ?: return null
    attempted = true
    return target.takeUnless { it == audio.reported }
  }

  fun request(text: Boolean, id: String): Boolean {
    val menu = menu(text)
    if (!menu.contains(id)) return false
    if (!text) attempted = true
    menu.requested = id.takeUnless { it == menu.reported }
    return true
  }

  fun reject(text: Boolean) { menu(text).requested = null }
  fun putStatus(dest: MutableMap<String, Any>) { for (menu in menus) menu.putStatus(dest) }

  private companion object {
    val VOICE = Regex("[a-zA-Z]{2,3}(?:[-_][\\w-]+)?(?:\\.\\d+)?")
  }
}
