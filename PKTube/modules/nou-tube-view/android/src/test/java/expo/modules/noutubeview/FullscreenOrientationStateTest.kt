package expo.modules.noutubeview

import android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
import android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
import android.content.pm.ActivityInfo.SCREEN_ORIENTATION_USER
import android.graphics.Rect
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowLayoutInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FullscreenOrientationStateTest {
  @Test
  fun buttonsWinEvenIfHeldInTheOppositeOrientation() {
    for (landscape in listOf(90, 270)) {
      val requests = mutableListOf<Int>()
      val session = FullscreenOrientationState { requests.add(it) }
      session.updateWatch(true, true, true)
      session.onOrientationChanged(0)
      session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
      for (angle in listOf(0, 359, -1, 45)) session.onOrientationChanged(angle)
      assertEquals(null, session.pendingRotation)
      assertEquals(SCREEN_ORIENTATION_SENSOR_LANDSCAPE, requests.last())
      session.onOrientationChanged(landscape)
      session.exit()
      for (angle in listOf(landscape, 180, -1, 310, 270, 90)) session.onOrientationChanged(angle)
      assertEquals(null, session.pendingRotation)
      assertEquals(SCREEN_ORIENTATION_PORTRAIT, requests.last())
      session.onOrientationChanged(350)
      assertEquals(null, session.pendingRotation)
      session.onOrientationChanged(landscape)
      assertEquals(true, session.pendingRotation)
      assertEquals(SCREEN_ORIENTATION_SENSOR_LANDSCAPE, requests.last())
      session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
      session.onOrientationChanged(0)
      assertEquals(false, session.pendingRotation)
      assertEquals(SCREEN_ORIENTATION_PORTRAIT, requests.last())
      session.exit()
      assertEquals(null, session.pendingRotation)
    }
  }

  @Test
  fun eitherRotationLockKeepsButtonsWorkingWithoutFollowingSensors() {
    for ((app, system) in listOf(true to false, false to true, false to false)) {
      val requests = mutableListOf<Int>()
      val session = FullscreenOrientationState { requests.add(it) }
      session.updateWatch(true, app, system)
      session.onOrientationChanged(0)
      session.onOrientationChanged(90)
      session.enter(FULLSCREEN_PORTRAIT_VIDEO)
      session.onOrientationChanged(270)
      session.onOrientationChanged(0)
      session.exit()
      assertFalse(session.listening)
      assertEquals(null, session.pendingRotation)
      assertEquals(listOf(SCREEN_ORIENTATION_PORTRAIT, SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
        SCREEN_ORIENTATION_PORTRAIT), requests)
    }
  }

  @Test
  fun lockingAndroidDuringPlaybackAndEnteringPipSuspendAutoRotation() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.updateWatch(true, true, true)
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onOrientationChanged(90)
    session.updateWatch(true, true, false)
    assertFalse(session.listening)
    assertEquals(SCREEN_ORIENTATION_SENSOR_LANDSCAPE, requests.last())
    session.updateWatch(true, true, true)
    session.onOrientationChanged(90)
    assertTrue(session.listening)
    session.onMultiWindowModeChanged(true)
    assertFalse(session.listening)
    session.exit()
    assertEquals(SCREEN_ORIENTATION_USER, requests.last())
    session.onMultiWindowModeChanged(false)
    assertEquals(SCREEN_ORIENTATION_PORTRAIT, requests.last())
    session.updateWatch(false, true, true)
    session.onOrientationChanged(0)
    assertFalse(session.listening)
    assertEquals(null, session.pendingRotation)
  }

  @Test
  fun rapidReversalOrMissingPlayerCancelsTheOutstandingRequest() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.updateWatch(true, true, true)
    session.onOrientationChanged(0)
    session.onOrientationChanged(90)
    session.onOrientationChanged(0)
    assertEquals(null, session.pendingRotation)
    assertEquals(SCREEN_ORIENTATION_PORTRAIT, requests.last())
    session.onOrientationChanged(270)
    session.cancelPendingRotation()
    assertEquals(null, session.pendingRotation)
    assertEquals(SCREEN_ORIENTATION_PORTRAIT, requests.last())
  }

  private fun fold(state: FoldingFeature.State) = WindowLayoutInfo(listOf(object : FoldingFeature {
    override val state = state
    override val bounds: Rect get() = error("Orientation policy does not use bounds")
    override val isSeparating = false
    override val occlusionType = FoldingFeature.OcclusionType.NONE
    override val orientation = FoldingFeature.Orientation.HORIZONTAL
  }))

  @Test
  fun foldingAndUnfoldingDuringExplicitFullscreenReappliesOrientation() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onWindowLayoutChanged(fold(FoldingFeature.State.HALF_OPENED))
    session.onWindowLayoutChanged(fold(FoldingFeature.State.FLAT))
    assertEquals(listOf(SCREEN_ORIENTATION_SENSOR_LANDSCAPE, SCREEN_ORIENTATION_USER,
      SCREEN_ORIENTATION_SENSOR_LANDSCAPE), requests)
  }

  @Test
  fun fullscreenEnteredInSplitScreenLocksLandscapeWhenReturningToFullWindow() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.onMultiWindowModeChanged(true)
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onMultiWindowModeChanged(false)
    session.onMultiWindowModeChanged(true)
    assertEquals(listOf(SCREEN_ORIENTATION_USER, SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
      SCREEN_ORIENTATION_USER), requests)
  }

  @Test
  fun leavingSplitScreenWhileHalfOpenedKeepsUserOrientation() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.onWindowLayoutChanged(fold(FoldingFeature.State.HALF_OPENED))
    session.onMultiWindowModeChanged(true)
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onMultiWindowModeChanged(false)
    assertEquals(listOf(SCREEN_ORIENTATION_USER), requests)
    session.onWindowLayoutChanged(WindowLayoutInfo(emptyList()))
    assertEquals(listOf(SCREEN_ORIENTATION_USER, SCREEN_ORIENTATION_SENSOR_LANDSCAPE), requests)
  }

  @Test
  fun windowCallbacksAfterFullscreenExitDoNotRequestOrientation() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.exit()
    session.onMultiWindowModeChanged(true)
    session.onWindowLayoutChanged(fold(FoldingFeature.State.HALF_OPENED))
    session.onMultiWindowModeChanged(false)
    session.onWindowLayoutChanged(fold(FoldingFeature.State.FLAT))
    assertEquals(listOf(SCREEN_ORIENTATION_SENSOR_LANDSCAPE), requests)
  }

  @Test
  fun pictureInPictureFullscreenExitDoesNotRelockOnReturn() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onMultiWindowModeChanged(true)
    // The PiP content script exits WebView fullscreen when PiP starts.
    session.exit()
    session.onMultiWindowModeChanged(false)
    assertEquals(listOf(SCREEN_ORIENTATION_SENSOR_LANDSCAPE, SCREEN_ORIENTATION_USER), requests)
  }

  @Test
  fun unchangedWindowReportsDoNotRelockOrientation() {
    val requests = mutableListOf<Int>()
    val session = FullscreenOrientationState { requests.add(it) }
    session.enter(FULLSCREEN_LANDSCAPE_EXPLICIT)
    session.onWindowLayoutChanged(fold(FoldingFeature.State.FLAT))
    session.onMultiWindowModeChanged(false)
    session.onWindowLayoutChanged(WindowLayoutInfo(emptyList()))
    assertEquals(listOf(SCREEN_ORIENTATION_SENSOR_LANDSCAPE), requests)
  }

  @Test
  fun gestureAndPortraitSessionsStayUserOrientedAcrossWindowChanges() {
    for (mode in listOf(FULLSCREEN_LANDSCAPE_GESTURE, FULLSCREEN_PORTRAIT_VIDEO)) {
      val requests = mutableListOf<Int>()
      val session = FullscreenOrientationState { requests.add(it) }
      session.enter(mode)
      session.onWindowLayoutChanged(fold(FoldingFeature.State.HALF_OPENED))
      session.onMultiWindowModeChanged(true)
      session.onWindowLayoutChanged(fold(FoldingFeature.State.FLAT))
      session.onMultiWindowModeChanged(false)
      assertEquals(listOf(SCREEN_ORIENTATION_USER), requests)
    }
  }
}
