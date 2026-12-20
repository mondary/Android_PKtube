package expo.modules.pkweb

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CastSoundTest {
  @Test fun fixedChromecastSkipsDeviceVolumeButCanStillUseYouTube() {
    val sound = CastSound()
    val status = JSONObject("""{"status":{"volume":{"level":1,"muted":false,"controlType":"fixed"}}}""")
    val yt = LoungeChannel.State(volume = 1.0, muted = false)
    val stream = JSONObject("""{"status":[{"volume":{"level":0.6,"muted":false},"supportedMediaCommands":12}]}""")
    for (mute in listOf(true, false)) {
      assertNull(sound.choose(mute, status, null, false, null))
      assertEquals(CastSound.Route.STREAM, sound.choose(mute, status, stream, true, yt))
      sound.reject(CastSound.Route.STREAM, mute)
      assertEquals(CastSound.Route.RENDERING, sound.choose(mute, status, stream, true, yt))
      assertEquals(CastSound.Route.LOUNGE, sound.choose(mute, status, stream, false, yt))
      sound.reject(CastSound.Route.LOUNGE, mute)
      assertNull(sound.choose(mute, status, stream, false, yt))
    }
  }

  @Test fun volumeAndMuteAreIndependent() {
    val sound = CastSound()
    val status = JSONObject("""{"status":{"volume":{"level":0.4,"muted":true}}}""")
    sound.reject(CastSound.Route.DEVICE, true)
    assertNull(sound.choose(true, status, null, false, null))
    assertEquals(CastSound.Route.DEVICE, sound.choose(false, status, null, false, null))
  }

  @Test fun youtubePlayerGainWithoutCommandBitsAllowsMuteAndRestoresExactLevel() {
    val sound = CastSound()
    val stream = JSONObject("""{"status":[{"mediaSessionId":7,"volume":{"level":0.37},"supportedMediaCommands":3}]}""")
    val yt = LoungeChannel.State()
    val route = sound.choose(false, null, stream, false, yt)!!
    assertEquals(CastSound.Route.STREAM, route)
    assertNull(sound.choose(true, null, stream, false, yt))
    assertFalse(sound.toggleGain(route, 0.37, true) { false })
    assertFalse(sound.silencedByGain(route, 0.0))
    val levels = mutableListOf<Double>()
    assertTrue(sound.toggleGain(route, 0.37, true, levels::add))
    assertTrue(sound.silencedByGain(route, 0.0))
    assertFalse(sound.toggleGain(CastSound.Route.DEVICE, 0.0, false, levels::add))
    assertTrue(sound.toggleGain(route, 0.0, false, levels::add))
    assertEquals(listOf(0.0, 0.37), levels)
  }
}
