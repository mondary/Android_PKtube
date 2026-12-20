package expo.modules.pkweb

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CastSoundTest {
  @Test fun fixedChromecastNeverUsesLoungeVolumeEvenWhenYoutubeAdvertisesIt() {
    val sound = CastSound()
    val status = JSONObject("""{"status":{"volume":{"level":1,"muted":false,"controlType":"fixed"}}}""")
    val yt = LoungeChannel.State(volume = 1.0, muted = false)
    val stream = JSONObject("""{"status":[{"volume":{"level":0.6,"muted":false},"supportedMediaCommands":12}]}""")
    for (mute in listOf(true, false)) {
      assertNull(sound.choose(mute, true, status, null, false, yt))
      assertEquals(CastSound.Route.STREAM, sound.choose(mute, true, status, stream, true, yt))
      sound.reject(CastSound.Route.STREAM, mute)
      assertEquals(CastSound.Route.RENDERING, sound.choose(mute, true, status, stream, true, yt))
      assertNull(sound.choose(mute, true, status, stream, false, yt))
      assertEquals(CastSound.Route.LOUNGE, sound.choose(mute, false, null, null, false, yt))
    }
  }

  @Test fun volumeAndMuteAreIndependent() {
    val sound = CastSound()
    val status = JSONObject("""{"status":{"volume":{"level":0.4,"muted":true}}}""")
    sound.reject(CastSound.Route.DEVICE, true)
    assertNull(sound.choose(true, true, status, null, false, null))
    assertEquals(CastSound.Route.DEVICE, sound.choose(false, true, status, null, false, null))
  }
}
