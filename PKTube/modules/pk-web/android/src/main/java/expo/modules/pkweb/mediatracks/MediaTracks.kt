package expo.modules.pkweb.mediatracks

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** Use on the player's application thread. Menu JSON is a shared, read-only snapshot. */
class MediaTracks(private val player: Player) {
  private class Menu {
    val overrides = mutableMapOf<String, TrackSelectionOverride>()
    val tracks = JSONArray()
    val json = JSONObject().put("tracks", tracks)
  }

  private var snapshot: Tracks? = null
  private var audioMenu: Menu? = null
  private var textMenu: Menu? = null

  fun menu(text: Boolean): JSONObject = snapshotMenu(text).json

  fun select(text: Boolean, id: String): Boolean {
    if (!player.isCommandAvailable(Player.COMMAND_SET_TRACK_SELECTION_PARAMETERS)) return false
    val type = if (text) C.TRACK_TYPE_TEXT else C.TRACK_TYPE_AUDIO
    val parameters = player.trackSelectionParameters.buildUpon()
    if (text && id.isEmpty()) {
      parameters.clearOverridesOfType(type).setTrackTypeDisabled(type, true)
    } else {
      val override = snapshotMenu(text).overrides[id] ?: return false
      parameters.setTrackTypeDisabled(type, false).setOverrideForType(override)
    }
    player.trackSelectionParameters = parameters.build()
    return true
  }

  private fun snapshotMenu(text: Boolean): Menu {
    // ExoPlayer replaces the immutable Tracks instance on changes, including selection.
    val tracks = player.currentTracks
    if (snapshot !== tracks) {
      snapshot = tracks
      audioMenu = null
      textMenu = null
    }
    return if (text) textMenu ?: buildMenu(tracks, true).also { textMenu = it }
    else audioMenu ?: buildMenu(tracks, false).also { audioMenu = it }
  }

  private fun buildMenu(tracks: Tracks, text: Boolean): Menu {
    val type = if (text) C.TRACK_TYPE_TEXT else C.TRACK_TYPE_AUDIO
    val menu = Menu()
    val names = mutableMapOf<String, Int>()
    var selected: String? = null
    var multiple = false
    val occurrences = mutableMapOf<String, Int>()
    for (group in tracks.groups) {
      if (group.type != type) continue
      val adaptive = !text && group.isAdaptiveSupported
      // Don't turn the bitrates of an adaptive audio rendition into separate languages.
      val choices = (0 until group.length).filter { group.isTrackSupported(it) }.groupBy { index ->
        val format = group.getTrackFormat(index)
        if (adaptive) "${format.language}:${format.label}:${format.roleFlags}" else index.toString()
      }
      for (indices in choices.values) {
        val format = group.getTrackFormat(indices.first())
        val key = "${group.mediaTrackGroup.id}:${format.language}:${format.label}:${format.roleFlags}:${if (adaptive) "" else format.id}"
        val base = (if (text) "t:" else "a:") + key.hashCode().toUInt().toString(16)
        val count = (occurrences[base] ?: 0) + 1
        occurrences[base] = count
        val id = if (count == 1) base else "$base:$count"
        val label = name(format, text).take(80)
        var name = label
        var number = names[label] ?: 0
        while (name in names) {
          val suffix = " (${++number})"
          name = label.take(80 - suffix.length) + suffix
        }
        names[name] = 1
        if (name != label) names[label] = number
        menu.overrides[id] = TrackSelectionOverride(group.mediaTrackGroup, indices)
        menu.tracks.put(JSONObject().put("id", id).put("name", name))
        if (indices.any(group::isTrackSelected)) {
          if (selected != null) multiple = true
          selected = id
        }
      }
    }
    if (!multiple && selected != null) menu.json.put("currentId", selected)
    else if (text && menu.tracks.length() > 0 && !tracks.isTypeSelected(type)) menu.json.put("currentId", "")
    return menu
  }

  private fun name(format: Format, text: Boolean): String {
    val french = Locale.getDefault().language == "fr"
    val label = format.label?.trim()?.takeIf { it.isNotEmpty() }
    val language = format.language?.takeUnless { it.isBlank() || it == "und" }?.let {
      Locale.forLanguageTag(it).displayName.ifBlank { it }
    }
    val title = when {
      language != null && label != null && !label.contains(language, ignoreCase = true) -> "$language · $label"
      label != null -> label
      language != null -> language
      !text -> "Audio"
      french -> "Sous-titres"
      else -> "Subtitles"
    }
    val role = when {
      format.selectionFlags and C.SELECTION_FLAG_FORCED != 0 -> if (french) "Forcés" else "Forced"
      format.roleFlags and C.ROLE_FLAG_COMMENTARY != 0 -> if (french) "Commentaires" else "Commentary"
      format.roleFlags and C.ROLE_FLAG_DESCRIBES_VIDEO != 0 -> if (french) "Audiodescription" else "Audio description"
      format.roleFlags and C.ROLE_FLAG_CAPTION != 0 -> "CC"
      else -> return title
    }
    return if (title.contains(role, ignoreCase = true)) title else "$title · $role"
  }
}
