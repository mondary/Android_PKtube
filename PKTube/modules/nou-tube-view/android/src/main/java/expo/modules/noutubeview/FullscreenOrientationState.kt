package expo.modules.noutubeview

import android.content.pm.ActivityInfo
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowLayoutInfo

// Only the foreground watch page owns the list orientation. Keep the requested
// orientation separate from the sensor: a button must win over the current pose.
internal class FullscreenOrientationState(private val applyOrientation: (Int) -> Unit) {
  private var mode: Int? = null
  private var halfOpened = false
  private var multiWindow = false
  private val preserve get() = halfOpened || multiWindow
  var watching = false
    private set
  private var autoRotate = false
  private var lastLandscape: Boolean? = null
  var pendingRotation: Boolean? = null
    private set
  val listening get() = autoRotate && !preserve

  fun updateWatch(active: Boolean, automatic: Boolean, systemRotation: Boolean) {
    val enabled = active && automatic && systemRotation
    if (watching == active && autoRotate == enabled) return
    watching = active
    autoRotate = enabled
    lastLandscape = null
    pendingRotation = null
    reapply()
  }

  fun enter(mode: Int) {
    this.mode = mode
    pendingRotation = null
    reapply()
  }

  fun exit() {
    mode = null
    pendingRotation = null
    reapply()
  }

  fun onOrientationChanged(degrees: Int) {
    if (!listening) return
    val landscape = when (degrees) {
      in 70..110, in 250..290 -> true
      in 0..20, in 340..359 -> false
      else -> return // Flat, diagonal or upside down: don't rearm a manual override.
    }
    val previous = lastLandscape
    lastLandscape = landscape
    if (previous == null || previous == landscape) return
    // A turn requests a real display change; the WebView handles fullscreen
    // synchronously in the resulting screen.orientation event.
    pendingRotation = landscape.takeIf { it != (mode != null) }
    reapply()
  }

  fun cancelPendingRotation() {
    if (pendingRotation == null) return
    pendingRotation = null
    reapply()
  }

  fun reapply() {
    if (watching) {
      applyOrientation(when {
        preserve -> ActivityInfo.SCREEN_ORIENTATION_USER
        pendingRotation ?: (mode != null) -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      })
    } else {
      mode?.let { applyOrientation(fullscreenOrientationFor(it, preserve)) }
    }
  }

  fun onWindowLayoutChanged(info: WindowLayoutInfo) {
    updateWindow(info.displayFeatures.filterIsInstance<FoldingFeature>().any {
      it.state == FoldingFeature.State.HALF_OPENED
    }, multiWindow)
  }

  fun onMultiWindowModeChanged(multiWindow: Boolean) {
    updateWindow(halfOpened, multiWindow)
  }

  private fun updateWindow(halfOpened: Boolean, multiWindow: Boolean) {
    val previousPreserve = preserve
    this.halfOpened = halfOpened
    this.multiWindow = multiWindow
    if (preserve == previousPreserve) return
    lastLandscape = null
    pendingRotation = null
    if (watching || mode == FULLSCREEN_LANDSCAPE_EXPLICIT) reapply()
  }
}
