package expo.modules.pkweb

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CastTracksTest {
  private fun menu(current: String, vararg ids: String): JSONObject {
    val tracks = ids.joinToString { id ->
      """{"id":"$id","name":"$id","original":${id.endsWith(".4")},"autoDubbed":${id.endsWith(".10")}}"""
    }
    return JSONObject("""{"currentId":"$current","tracks":[$tracks]}""")
  }

  @Test fun frenchOriginalWinsOverAnEnglishAutoDubOnTheTv() {
    val voices = CastTracks("v", menu("fr.4", "en.10", "fr.4"))
    voices.updateBox(JSONObject().put("audio", menu("en.10", "fr.4", "en.10")))
    assertEquals("fr.4", voices.initial())
    assertTrue(voices.request(false, "fr.4"))
    val waiting = mutableMapOf<String, Any>()
    voices.putStatus(waiting)
    assertEquals("en.10", waiting["audioTrackId"])
    assertEquals("fr.4", waiting["requestedAudioId"])
    voices.updateBox(JSONObject().put("audio", menu("fr.4", "fr.4", "en.10")))
    val done = mutableMapOf<String, Any>()
    voices.putStatus(done)
    assertEquals("fr.4", done["audioTrackId"])
    assertFalse(done.containsKey("requestedAudioId"))
  }

  @Test fun frenchDubCanBeOverriddenAndIsNotReapplied() {
    val menu = menu("en.4", "en.4", "fr-CA.10")
    val voices = CastTracks("v", menu)
    assertEquals("fr-CA.10", voices.initial())
    assertTrue(voices.request(false, "en.4"))
    voices.updateBox(JSONObject().put("audio", menu))
    assertNull(voices.initial())
    assertEquals("en.4", CastTracks("v", menu.put("preferFrench", false)).initial())
  }

  @Test fun noFrenchKeepsPhoneVoiceAndPlaylistChangesNeverReuseIds() {
    val voices = CastTracks("v", menu("de.10", "en.4", "de.10"))
    assertEquals("de.10", voices.initial())
    assertFalse(voices.request(false, "fr.4"))
    val next = voices.next("new")
    assertFalse(next.request(false, "de.10"))
    assertNull(next.initial())
    next.updateBox(JSONObject().put("audio", menu("en.4", "fr.10", "en.4")))
    assertEquals("fr.10", next.initial())
  }

  @Test fun castAudioSelectionPreservesSubtitlesAndNeverUsesTheirLanguageAsAudio() {
    val voices = CastTracks("v", menu("en.4", "fr.10", "en.4"))
    voices.updateMedia(JSONObject("""{"activeTrackIds":[12,26],"media":{"tracks":[
      {"trackId":12,"type":"AUDIO","language":"en"},{"trackId":26,"type":"TEXT","language":"fr"},
      {"trackId":17,"type":"AUDIO","language":"fr"}]}}"""))
    assertEquals("[26,17]", voices.castSelection(false, "fr.10").toString())
    assertNull(voices.castSelection(false, "de.4"))
    assertEquals("[12]", voices.castSelection(true, "").toString())
  }

  @Test fun streamSelectionsRetainOtherTypesEvenAcrossPartialStatuses() {
    val tracks = CastTracks()
    tracks.updateMedia(JSONObject("""{"mediaSessionId":9,"media":{"tracks":[
      {"trackId":0,"type":"AUDIO","language":"fr"},{"trackId":2,"type":"AUDIO","language":"en"},
      {"trackId":3,"type":"TEXT","language":"fr","subtype":"CAPTIONS"},
      {"trackId":5,"type":"TEXT","language":"fr","subtype":"SUBTITLES"},
      {"trackId":7,"type":"TEXT","subtype":"CHAPTERS"}]}}"""))
    assertNull(tracks.initial())
    assertEquals("[0]", tracks.castSelection(false, "cast:0").toString())
    assertFalse(tracks.request(false, "cast:5"))
    assertFalse(tracks.request(true, "cast:7"))
    tracks.updateMedia(JSONObject("""{"mediaSessionId":9,"activeTrackIds":[0,3,7]}"""))
    assertEquals("[0,7,5]", tracks.castSelection(true, "cast:5").toString())
    tracks.updateMedia(JSONObject("""{"mediaSessionId":9,"activeTrackIds":[0,7,5]}"""))
    tracks.updateMedia(JSONObject("""{"mediaSessionId":9,"currentTime":100}"""))
    assertEquals("[7,5,2]", tracks.castSelection(false, "cast:2").toString())
    assertEquals("[0,7]", tracks.castSelection(true, "").toString())
    tracks.updateMedia(JSONObject("""{"mediaSessionId":9,"activeTrackIds":[0,7]}"""))
    assertTrue(tracks.confirmed(true, ""))
    assertTrue(tracks.confirmed(false, "cast:0"))
    tracks.updateMedia(JSONObject("""{"mediaSessionId":10}"""))
    assertNull(tracks.castSelection(false, "cast:0"))
    assertFalse(tracks.request(true, "cast:5"))
  }

  @Test fun originalOrAutomaticCaptionsAndOffAreConfirmedOnlyByTheCurrentVideo() {
    val tracks = CastTracks("video", menu("fr.4", "fr.4").put("captions", JSONObject("""{"tracks":[
      {"id":".en","languageCode":"en","name":"English"},
      {"id":"a.en","languageCode":"en","kind":"asr","name":"English auto"}]}""")))
    assertTrue(tracks.request(true, "a.en"))
    assertEquals("asr", tracks.loungeParams(true, "a.en")?.get("kind"))
    assertEquals("a.en", tracks.loungeParams(true, "a.en")?.get("vss_id"))
    assertNull(tracks.loungeParams(true, "fr.4"))
    val event = LoungeChannel.Subtitles("en", "asr", "", "")
    tracks.updateLounge(LoungeChannel.State(videoId = "old", subtitles = event))
    assertFalse(tracks.confirmed(true, "a.en"))
    tracks.updateLounge(LoungeChannel.State(videoId = "video", audioTrackId = "fr.4", subtitles = event))
    assertTrue(tracks.confirmed(true, "a.en"))
    assertTrue(tracks.request(true, ""))
    assertEquals("", tracks.loungeParams(true, "")?.get("languageCode"))
    val waiting = mutableMapOf<String, Any>()
    tracks.putStatus(waiting)
    assertEquals("a.en", waiting["subtitleTrackId"])
    assertEquals("", waiting["requestedSubtitleId"])
    assertEquals("fr.4", waiting["audioTrackId"])
    tracks.updateLounge(LoungeChannel.State(videoId = "video", subtitles = LoungeChannel.Subtitles("", "", "", "")))
    assertTrue(tracks.confirmed(true, ""))
    assertFalse(tracks.next("other").request(true, ".en"))
  }

  @Test fun streamingBoxSpeaksOpaqueTrackIdsAndDoesNotConfirmARejectedSelection() {
    val tracks = CastTracks()
    tracks.updateBox(JSONObject().put("audio", menu("a:f11", "a:f11", "a:f12")).put("subtitles", menu("", "t:033")))
    assertTrue(tracks.request(true, "t:033"))
    tracks.reject(true)
    assertTrue(tracks.confirmed(true, ""))
    assertTrue(tracks.confirmed(false, "a:f11"))
    assertFalse(tracks.request(false, ""))
    assertTrue(tracks.request(false, "a:f12"))
    tracks.updateBox(JSONObject().put("audio", menu("a:f12", "a:f11", "a:f12")))
    assertTrue(tracks.confirmed(false, "a:f12"))
    val status = mutableMapOf<String, Any>()
    tracks.putStatus(status)
    assertFalse(status.containsKey("requestedSubtitleId"))
    assertFalse(status.containsKey("requestedAudioId"))
  }
}
