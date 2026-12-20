package expo.modules.pkweb

import org.json.JSONArray
import org.json.JSONObject

/** Per-video voice choices. YouTube language IDs and Cast's numeric track IDs are not interchangeable. */
internal class CastAudio(val videoId: String, phone: JSONObject, private val preferFrench: Boolean = phone.optBoolean("preferFrench", true)) {
  private data class Voice(val id: String, val name: String, val original: Boolean, val autoDubbed: Boolean) {
    val french = id.substringBefore('.').substringBefore('-').substringBefore('_').equals("fr", true)
    fun toMap() = mapOf("id" to id, "name" to name, "original" to original, "autoDubbed" to autoDubbed)
  }

  private val phoneId = phone.optString("currentId")
  private var tracks = read(phone)
  private var menu = tracks.map { it.toMap() }
  private var attempted = false
  private var requested: String? = null
  private var reported: String? = null
  private var castIds = emptyMap<String, Long>()
  private var activeIds: JSONArray? = null

  fun next(id: String) = CastAudio(id, JSONObject(), preferFrench)

  private fun read(audio: JSONObject): List<Voice> {
    val list = audio.optJSONArray("tracks") ?: return emptyList()
    return buildList {
      for (i in 0 until minOf(80, list.length())) {
        val track = list.optJSONObject(i) ?: continue
        val id = track.optString("id")
        if (!VALID.matches(id) || id == "und") continue
        add(Voice(id, track.optString("name", id).take(100), track.optBoolean("original"), track.optBoolean("autoDubbed")))
      }
    }.distinctBy { it.id }
  }

  private fun replace(voices: List<Voice>) {
    if (voices.isEmpty() || voices == tracks) return
    tracks = voices
    menu = tracks.map { it.toMap() }
  }

  fun updateBox(audio: JSONObject) {
    replace(read(audio))
    report(audio.optString("currentId"))
  }

  // A Chromecast may expose an audio menu even if the phone player was not ready.
  // Match exact IDs or unambiguous language codes only. Keep all active text tracks.
  fun updateMedia(entry: JSONObject) {
    val list = entry.optJSONObject("media")?.optJSONArray("tracks")
    if (list != null) {
      val ids = mutableMapOf<String, Long>()
      val voices = mutableListOf<Voice>()
      for (i in 0 until minOf(200, list.length())) {
        val track = list.optJSONObject(i) ?: continue
        if (track.optString("type") != "AUDIO") continue
        val number = track.optLong("trackId", -1).takeIf { it >= 0 } ?: continue
        val language = track.optString("language")
        val id = track.optJSONObject("customData")?.optString("audioTrackId")?.takeIf { VALID.matches(it) }
          ?: tracks.singleOrNull { it.id.substringBefore('.').equals(language, true) }?.id ?: language
        if (!VALID.matches(id) || id == "und") continue
        ids[id] = number
        voices.add(Voice(id, track.optString("name", language).ifBlank { id }, id.endsWith(".4"), false))
      }
      castIds = ids
      if (tracks.isEmpty()) replace(voices.distinctBy { it.id })
    }
    entry.optJSONArray("activeTrackIds")?.let { activeIds = it }
    val active = activeIds ?: return
    for (i in 0 until active.length()) {
      castIds.entries.firstOrNull { it.value == active.optLong(i) }?.let { report(it.key); return }
    }
  }

  fun castSelection(id: String): JSONArray? {
    val number = castIds[id] ?: return null
    val active = activeIds ?: return null
    val selection = JSONArray()
    for (i in 0 until active.length()) {
      val current = active.optLong(i)
      if (current !in castIds.values) selection.put(current)
    }
    return selection.put(number)
  }

  fun report(id: String?) {
    if (id.isNullOrBlank()) return
    reported = id
    if (id == requested) requested = null
  }

  fun preferredId(): String? {
    val french = if (preferFrench) tracks.filter { it.french } else emptyList()
    val target = french.firstOrNull { it.original } ?: french.firstOrNull { it.id == phoneId }
      ?: french.firstOrNull { !it.autoDubbed } ?: french.firstOrNull() ?: tracks.firstOrNull { it.id == phoneId }
      ?: tracks.firstOrNull { it.original }
    return target?.id
  }

  fun initial(): String? {
    if (attempted || tracks.isEmpty()) return null
    val target = preferredId() ?: return null
    attempted = true
    return target.takeUnless { it == reported }
  }

  fun request(video: String, trackId: String): Boolean {
    if (video != videoId || tracks.none { it.id == trackId }) return false
    attempted = true
    requested = trackId
    return true
  }

  fun putStatus(dest: MutableMap<String, Any>) {
    if (menu.isNotEmpty()) dest["audioTracks"] = menu
    reported?.let { dest["audioTrackId"] = it }
    requested?.let { dest["requestedAudioId"] = it }
  }

  private companion object {
    val VALID = Regex("[a-zA-Z]{2,3}(?:[-_][\\w-]+)?(?:\\.\\d+)?")
  }
}
