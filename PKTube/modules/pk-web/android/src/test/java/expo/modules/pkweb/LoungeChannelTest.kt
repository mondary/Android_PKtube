package expo.modules.pkweb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.EOFException
import java.io.IOException
import java.io.Reader

class LoungeChannelTest {
  private fun frame(json: String) = "${json.length + 1}\n$json\n"

  @Test
  fun tvCodeKeepsLeadingZerosAndRejectsActivationCodesAndInjectedFields() {
    assertEquals("001234567890", LoungeChannel.normalizeCode(" 001 234 567 890 "))
    assertEquals("001234567890", LoungeChannel.normalizeCode("0012-3456-7890"))
    for (bad in listOf("", "ABCD-EFGH", "00123456789", "0012345678901", "00123456789０", "001234567890&x=1")) {
      assertNull(LoungeChannel.normalizeCode(bad))
    }
  }

  @Test
  fun pairingRequiresScreenAndTokenFromTheSameScreenObject() {
    val reply = """{"screen":{"screenId":"tv-1","name":"Télé \"Salon\"","loungeToken":"a_b-1"}}"""
    assertEquals(LoungeChannel.Pairing("tv-1", "Télé \"Salon\"", "a_b-1"), LoungeChannel.parsePairing(reply))
    assertNull(LoungeChannel.parsePairing("""{"screen":{"screenId":"tv"},"loungeToken":"wrong"}"""))
    assertNull(LoungeChannel.parsePairing("""{"screen":{"screenId":null,"loungeToken":"abc"}}"""))
    assertNull(LoungeChannel.parsePairing("""{"screen":{"screenId":"tv","loungeToken":" "}}"""))
    assertNull(LoungeChannel.parsePairing("not json"))
  }

  @Test
  fun multilineFramesPublishBeforeEndOfStreamAndAcknowledgeUnknownEvents() {
    val session = LoungeChannel.Session { 1_000L }
    val bind = frame("""[[0,["c","SID","",8]]
      ,[1,["S","GS"]]
      ,[2,["loungeStatus",{"devices":"[{\"name\":\"Télé ] [\"}]"}]]
      ,[3,["nowPlaying",{"videoId":"dQw4w9WgXcQ","currentTime":"42.5","duration":"120","state":"1"}]]
      ]""")
    val live = frame("""[[4,["onVolumeChanged",{"volume":"38","muted":"false"}]],[5,["noop"]]]""")
    val stream = object : Reader() {
      var part = 0
      override fun read(dst: CharArray, off: Int, len: Int): Int {
        val chunk = when (part++) {
          0 -> bind.take(2)
          1 -> bind.drop(2)
          2 -> {
            assertEquals(3, session.aid)
            assertEquals(42.5, session.state.position)
            live
          }
          else -> return -1
        }
        chunk.toCharArray(dst, off)
        return chunk.length
      }
      override fun close() = Unit
    }
    session.read(stream.buffered())
    assertEquals(5, session.aid)
    assertEquals(
      LoungeChannel.State(42.5, 120.0, true, false, "dQw4w9WgXcQ", 0.38, false, null, 1_000L, playbackAt = 1_000L),
      session.state,
    )
  }

  @Test
  fun nowPlayingVolumeAndCaptionEventsAreIndependentOfThePreviousVideo() {
    val session = LoungeChannel.Session { 1000L }
    session.read("""[[1,["nowPlaying",{"videoId":"one","volume":"32","muted":"1"}]],
      [2,["onSubtitlesTrackChanged",{"videoId":"one","languageCode":"fr","kind":"asr","vss_id":"a.fr"}]],
      [3,["onSubtitlesTrackChanged",{"videoId":"old","languageCode":"en"}]]]""".reader())
    assertEquals(0.32, session.state.volume)
    assertEquals(true, session.state.muted)
    assertEquals(LoungeChannel.Subtitles("fr", "asr", "", "a.fr"), session.state.subtitles)
    session.read("""[[4,["onSubtitlesTrackChanged",{"videoId":"one","languageCode":""}]]]""".reader())
    assertEquals("", session.state.subtitles?.language)
    session.read("""[[5,["nowPlaying",{"videoId":"two"}]]]""".reader())
    assertNull(session.state.subtitles)
    assertEquals(0.32, session.state.volume)
  }

  @Test
  fun transitionsUsePreviousRateAndDoNotCountPausedOrBufferingTime() {
    var now = 1_000L
    val session = LoungeChannel.Session { now }
    session.read("""[[1,["nowPlaying",{"currentTime":10,"duration":"30","state":1}]]]""".reader())
    now += 2_000
    session.read("""[[2,["onPlaybackSpeedChanged",{"playbackSpeed":"1.5"}]]]""".reader())
    assertEquals(12.0, session.state.position)
    assertEquals(1.5, session.state.rate)
    now += 4_000
    session.read("""[[3,["onStateChange",{"state":"2"}]]]""".reader())
    assertEquals(18.0, session.state.position)
    assertEquals(false, session.state.playing)
    now += 90_000
    session.read("""[[4,["onStateChange",{"state":3}]]]""".reader())
    assertEquals(true, session.state.buffering)
    now += 10_000
    session.read("""[[5,["onStateChange",{"state":1}]]]""".reader())
    assertEquals(18.0, session.state.position)
    assertEquals(now, session.state.positionAt)
    now += 12_000
    session.read("""[[6,["onStateChange",{"state":0}]]]""".reader())
    assertEquals(30.0, session.state.position)
    assertEquals(false, session.state.buffering)
  }

  @Test
  fun stalePlaybackIsNotProjectedOrCarriedAcrossVideos() {
    var now = 1_000L
    val session = LoungeChannel.Session { now }
    session.read("""[[1,["nowPlaying",{"videoId":"old","currentTime":"55","duration":80,"state":"1"}]]]""".reader())
    now += 70_000
    session.read("""[[2,["onStateChange",{"state":2}]]]""".reader())
    assertNull(session.state.position)
    assertEquals(0L, session.state.positionAt)
    session.read("""[[3,["onStateChange",{"currentTime":12.5,"state":1}]]]""".reader())
    assertEquals(12.5, session.state.position)
    session.read("""[[4,["nowPlaying",{"videoId":"new"}]]]""".reader())
    assertEquals(LoungeChannel.State(videoId = "new"), session.state)
    session.read("""[[5,["nowPlaying",{"listId":"queue"}]]]""".reader())
    assertNull(session.state.videoId)
  }

  @Test
  fun aVoiceAndSpeedBelongToOneVideoAndNeverComeFromSubtitlesOrAnOldReply() {
    var now = 100L
    val session = LoungeChannel.Session { now }
    session.read("""[[1,["nowPlaying",{"videoId":"first","audioTrackId":"en.10","playbackSpeed":"1"}]]]""".reader())
    now = 200
    session.read("""[[2,["onAudioTrackChanged",{"videoId":"first","audioTrackId":"fr.4"}]],
      [3,["onPlaybackSpeedChanged",{"playbackSpeed":"2"}]],[4,["onSubtitlesTrackChanged",{"languageCode":"de"}]]]""".reader())
    assertEquals("fr.4", session.state.audioTrackId)
    assertEquals(2.0, session.state.rate)
    assertEquals(200L, session.state.rateAt)
    session.read("""[[5,["nowPlaying",{"videoId":"next"}]],[6,["onAudioTrackChanged",{"videoId":"first","audioTrackId":"fr.4"}]]]""".reader())
    assertNull(session.state.audioTrackId)
    assertNull(session.state.rate)
  }

  @Test
  fun truncatedGetResumesWithoutApplyingDuplicateEventsOrInvalidSamples() {
    val session = LoungeChannel.Session { 1_000L }
    val volume = frame("""[[1,["onVolumeChanged",{"volume":1,"muted":true}]]]""")
    assertThrows(EOFException::class.java) { session.read((volume + "45\n[[2,[").reader()) }
    assertEquals(1, session.aid)
    session.read("""[[1,["onVolumeChanged",{"volume":100,"muted":false}]],
      [2,["onVolumeChanged",{"volume":-1}]],
      [3,["onPlaybackSpeedChanged",{"playbackSpeed":"Infinity"}]],
      [4,["onStateChange",{"currentTime":"NaN","duration":"-1"}]]]""".reader())
    assertEquals(4, session.aid)
    assertEquals(LoungeChannel.State(volume = 0.01, muted = true), session.state)
  }

  @Test
  fun terminalEventStopsProcessingEvenInsideOneFrame() {
    val session = LoungeChannel.Session()
    session.read("""[[1,["loungeScreenDisconnected"]],[2,["onStateChange",{"state":1}]]]""".reader())
    assertFalse(session.active)
    assertEquals(1, session.aid)
    assertNull(session.state.playing)
  }

  @Test
  fun excessiveNestingIsRejectedBeforeJsonRecursion() {
    val session = LoungeChannel.Session()
    assertThrows(IOException::class.java) { session.read("[".repeat(100).reader()) }
  }
}
