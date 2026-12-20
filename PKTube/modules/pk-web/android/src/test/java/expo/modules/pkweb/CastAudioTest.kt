package expo.modules.pkweb

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CastAudioTest {
  private fun menu(current: String, vararg ids: String): JSONObject {
    val tracks = ids.joinToString { id ->
      """{"id":"$id","name":"$id","original":${id.endsWith(".4")},"autoDubbed":${id.endsWith(".10")}}"""
    }
    return JSONObject("""{"currentId":"$current","tracks":[$tracks]}""")
  }

  @Test fun frenchOriginalWinsOverAnEnglishAutoDubOnTheTv() {
    val voices = CastAudio("v", menu("fr.4", "en.10", "fr.4"))
    voices.updateBox(menu("en.10", "fr.4", "en.10"))
    assertEquals("fr.4", voices.initial())
    assertTrue(voices.request("v", "fr.4"))
    val waiting = mutableMapOf<String, Any>()
    voices.putStatus(waiting)
    assertEquals("en.10", waiting["audioTrackId"])
    assertEquals("fr.4", waiting["requestedAudioId"])
    voices.report("fr.4")
    val done = mutableMapOf<String, Any>()
    voices.putStatus(done)
    assertEquals("fr.4", done["audioTrackId"])
    assertFalse(done.containsKey("requestedAudioId"))
  }

  @Test fun frenchDubCanBeOverriddenAndIsNotReapplied() {
    val menu = menu("en.4", "en.4", "fr-CA.10")
    val voices = CastAudio("v", menu)
    assertEquals("fr-CA.10", voices.initial())
    assertTrue(voices.request("v", "en.4"))
    voices.report("en.4")
    assertNull(voices.initial())
    assertEquals("en.4", CastAudio("v", menu.put("preferFrench", false)).initial())
  }

  @Test fun noFrenchKeepsPhoneVoiceAndPlaylistChangesNeverReuseIds() {
    val voices = CastAudio("v", menu("de.10", "en.4", "de.10"))
    assertEquals("de.10", voices.initial())
    assertFalse(voices.request("v", "fr.4"))
    val next = voices.next("new")
    assertFalse(next.request("v", "de.10"))
    assertNull(next.initial())
    next.updateBox(menu("en.4", "fr.10", "en.4"))
    assertEquals("fr.10", next.initial())
  }

  @Test fun castAudioSelectionPreservesSubtitlesAndNeverUsesTheirLanguageAsAudio() {
    val voices = CastAudio("v", menu("en.4", "fr.10", "en.4"))
    voices.updateMedia(JSONObject("""{"activeTrackIds":[12,26],"media":{"tracks":[
      {"trackId":12,"type":"AUDIO","language":"en"},{"trackId":26,"type":"TEXT","language":"fr"},
      {"trackId":17,"type":"AUDIO","language":"fr"}]}}"""))
    assertEquals("[26,17]", voices.castSelection("fr.10").toString())
    assertNull(voices.castSelection("de.4"))
  }
}
