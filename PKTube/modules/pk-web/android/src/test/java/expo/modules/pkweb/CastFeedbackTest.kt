package expo.modules.pkweb

import org.junit.Assert.*
import org.junit.Test

class CastFeedbackTest {
  @Test fun anIgnoredDoubleSpeedIsNeverConfirmedByHttpOrAnOldSample() {
    val feedback = CastFeedback()
    feedback.requestRate(2.0, 1000)
    feedback.observeRate(2.0, 950, 1300)
    assertNotNull(feedback.pendingRate)
    feedback.observeRate(1.0, 4200, 4300)
    assertNull(feedback.pendingRate)
    assertTrue(feedback.rateUnconfirmed)
    feedback.observeRate(2.0, 4500, 4600)
    assertFalse(feedback.rateUnconfirmed)
  }

  @Test fun releasingBeforeTheBoostReplyCancelsItsFallbackAndWaitsForTheRestoredSpeed() {
    val feedback = CastFeedback()
    val boost = feedback.requestRate(2.0, 1000)
    feedback.requestRate(1.5, 1200)
    feedback.observeRate(2.0, 1300, 1300)
    assertNotSame(boost, feedback.pendingRate)
    assertEquals(1.5, feedback.pendingRate?.value)
    feedback.observeRate(1.5, 1500, 1501)
    assertNull(feedback.pendingRate)
    assertFalse(feedback.rateUnconfirmed)
  }

  @Test fun freshCastTimeReplacesStaleLoungeTimeAndSeekDoesNotSnapBack() {
    val yt = LoungeChannel.State(position = 20.0, positionAt = 1000)
    assertFalse(CastFeedback.useLoungePosition(yt, 1800, true))
    assertTrue(CastFeedback.useLoungePosition(yt, 1800, false))
    assertTrue(CastFeedback.useLoungePosition(yt, 950, true))
    val feedback = CastFeedback()
    feedback.seek(32000, 2000)
    assertEquals(32000L, feedback.pendingSeek(32100, 1900, 2300))
    assertEquals(32000L, feedback.pendingSeek(22000, 2300, 2600))
    assertNull(feedback.pendingSeek(33500, 3000, 3100))
    feedback.seek(12000, 4000)
    assertNull(feedback.pendingSeek(36000, 7900, 8001))
  }
}
