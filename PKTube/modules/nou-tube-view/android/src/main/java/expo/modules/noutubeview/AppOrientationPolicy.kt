package expo.modules.noutubeview

import android.content.pm.ActivityInfo

// All access is on the UI thread. The watch page owns the activity while
// visible; other pages use the app preference, including during fullscreen.
internal class AppOrientationPolicy {
  var forceLandscape = false
    private set
  private var initialized = false
  private var fullscreenOwner: Any? = null
  private var restoreFullscreen: (() -> Unit)? = null

  fun initialize(readForceLandscape: () -> Boolean) {
    if (initialized) return
    forceLandscape = readForceLandscape()
    initialized = true
  }

  fun orientationFor(orientation: Int = ActivityInfo.SCREEN_ORIENTATION_USER): Int =
    if (forceLandscape) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else orientation

  fun update(forceLandscape: Boolean, applyOrientation: (Int) -> Unit) {
    initialized = true
    if (this.forceLandscape == forceLandscape) return
    this.forceLandscape = forceLandscape
    val restore = restoreFullscreen
    if (restore != null) restore() else applyOrientation(orientationFor())
  }

  fun fullscreen(owner: Any, restore: () -> Unit) {
    fullscreenOwner = owner
    restoreFullscreen = restore
  }

  fun exitFullscreen(owner: Any): Boolean {
    if (fullscreenOwner !== owner) return false
    fullscreenOwner = null
    restoreFullscreen = null
    return true
  }

  fun reapplyForced(applyOrientation: (Int) -> Unit) {
    if (forceLandscape) restoreFullscreen?.invoke() ?: applyOrientation(orientationFor())
  }
}

internal val nouOrientationPolicy = AppOrientationPolicy()
