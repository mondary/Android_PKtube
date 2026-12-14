package expo.modules.pkweb

import android.content.Context
import android.os.Build
import android.view.Window
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class PKVideoSource : Record {
  @Field var url: String = ""
  @Field var label: String = ""
  @Field var referer: String = ""
  @Field var userAgent: String = ""
  @Field var cookies: String = ""
}

/** Where a resumed film is taken up, and where the corner player rests. */
class PKPlayOptions : Record {
  @Field var startPositionMs: Double = 0.0
  @Field var miniX: Double = 1.0
  @Field var miniY: Double = 1.0
  /** "center" for the square readout, "sides" for the YouTube-like gauges. */
  @Field var gestureHud: String = "center"
  /** 0.25 to 4: how much a drag moves the volume or brightness. */
  @Field var gestureSensitivity: Double = 1.0
  @Field var speedMode: String = "cycle"
  @Field var showQuality: Boolean = true
  @Field var showZoom: Boolean = true
  /** The page the stream came from: names the file saved from the player. */
  @Field var pageTitle: String = ""
}

class PKWebModule : Module() {
  private var immersiveWindow: Window? = null
  private var previousCutoutMode = 0
  private var previousNavigationContrast = false

  private fun context(): Context =
    appContext.reactContext?.applicationContext ?: throw IllegalStateException("Application context is unavailable")

  private suspend fun <T> onMain(block: () -> T): T = withContext(Dispatchers.Main) { block() }

  override fun definition() = ModuleDefinition {
    Name("PKWeb")

    Constant("castSupported") { PKCast.supported }

    // The Android player reports while it plays: where the stream is, and
    // where the corner player was dropped.
    Events("playerProgress", "playerMiniPosition", "playerDownload")

    AsyncFunction("playVideo") Coroutine { sources: List<PKVideoSource>, initialIndex: Int, zoom: Int, bufferMinutes: Int, cacheMb: Int, prefetchMinutes: Int, options: PKPlayOptions ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      withContext(Dispatchers.Main) {
        // A stream chosen while a previous one still plays replaces it.
        if (PKVideoPlayer.isActive()) PKVideoPlayer.closeActive()
        suspendCancellableCoroutine<Map<String, Any>> { continuation ->
          try {
            PKVideoPlayer.show(
              activity, sources, initialIndex, zoom, bufferMinutes, cacheMb, prefetchMinutes,
              options.startPositionMs.toLong(), options.miniX.toFloat(), options.miniY.toFloat(),
              options.gestureHud, options.gestureSensitivity,
              options.speedMode, options.showQuality, options.showZoom, options.pageTitle,
              expo.modules.pkweb.PKVideoPlayer.Listener(
                closed = { started, finalZoom, index, positionMs, durationMs ->
                  if (continuation.isActive) continuation.resume(mapOf(
                    "started" to started, "zoom" to finalZoom, "index" to index,
                    "positionMs" to positionMs, "durationMs" to durationMs,
                  ))
                },
                progress = { index, positionMs, durationMs ->
                  sendEvent("playerProgress", mapOf(
                    "index" to index, "positionMs" to positionMs, "durationMs" to durationMs,
                  ))
                },
                miniPosition = { x, y -> sendEvent("playerMiniPosition", mapOf("x" to x, "y" to y)) },
                download = { source, pageTitle ->
                  sendEvent("playerDownload", mapOf(
                    "url" to source.url,
                    "title" to pageTitle,
                    "label" to source.label,
                    "referer" to source.referer,
                    "userAgent" to source.userAgent,
                    "cookies" to source.cookies,
                  ))
                },
              ),
            )
          } catch (error: Exception) {
            if (continuation.isActive) continuation.resumeWithException(error)
          }
        }
      }
    }

    // Closes the Android player from the app: the browser is closing, or a
    // corner player is in the way of the stream that was just chosen.
    AsyncFunction("closeVideo") Coroutine { ->
      onMain { PKVideoPlayer.closeActive() }
    }

    // The detected stream goes to the Cast device; the phone keeps its own player.
    // A stream chosen while casting replaces the media on the same receiver and
    // resumes at the same position, which is how the remote changes quality.
    AsyncFunction("castVideo") Coroutine { url: String, title: String, positionMs: Double, rate: Double ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      onMain { PKCast.cast(activity, url, title, positionMs, rate) }
    }

    // Casts a YouTube video directly via Google Cast's YouTube receiver and
    // Lounge handshake, without handing off to a third-party app.
    AsyncFunction("castYouTube") Coroutine { videoId: String, title: String, positionSec: Double, listId: String ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      onMain { PKCast.castYouTube(activity, videoId, title, positionSec, listId) }
    }

    AsyncFunction("castStatus") Coroutine { ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      onMain { PKCast.status(activity) }
    }
    AsyncFunction("castControl") Coroutine { action: String, value: Double ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      onMain { PKCast.control(activity, action, value) }
    }

    // A page player in fullscreen gets the whole screen: no status or
    // navigation bar, a swipe brings them back.
    AsyncFunction("setFullscreenBars") Coroutine { hidden: Boolean ->
      onMain {
        if (hidden) {
          val window = appContext.currentActivity?.window ?: return@onMain
          if (immersiveWindow !== window) {
            restoreFullscreenWindow()
            immersiveWindow = window
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
              previousCutoutMode = window.attributes.layoutInDisplayCutoutMode
              window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                  WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
              }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
              previousNavigationContrast = window.isNavigationBarContrastEnforced
              window.isNavigationBarContrastEnforced = false
            }
          }
          val controller = WindowCompat.getInsetsController(window, window.decorView)
          controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
          controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
          restoreFullscreenWindow()
        }
      }
    }

    AsyncFunction("setPreferredColorScheme") Coroutine { scheme: String ->
      Gecko.setPreferredColorScheme(context(), scheme)
    }

    // One sound at a time: a new playback asks the other engines to pause.
    AsyncFunction("pauseAllVideos") Coroutine { ->
      onMain { Gecko.pauseAllSessions() }
    }
    AsyncFunction("pauseNativePlayer") Coroutine { ->
      onMain { PKVideoPlayer.pauseActive() }
    }

    AsyncFunction("listExtensions") Coroutine { ->
      Gecko.list(context()).map { it.toMap() }
    }

    AsyncFunction("ensureExtension") Coroutine { url: String, id: String ->
      Gecko.ensure(context(), url, id)
    }

    AsyncFunction("installExtension") Coroutine { url: String ->
      Gecko.install(context(), url)
    }

    AsyncFunction("uninstallExtension") Coroutine { id: String -> Gecko.uninstall(context(), id) }
    AsyncFunction("enableExtension") Coroutine { id: String -> Gecko.enable(context(), id) }
    AsyncFunction("disableExtension") Coroutine { id: String -> Gecko.disable(context(), id) }
    AsyncFunction("updateExtensions") Coroutine { -> Gecko.updateAll(context()) }

    View(PKWebView::class) {
      Events("onNavigate", "onMessage", "onOpenLink")
      OnViewDestroys { it.close() }
      AsyncFunction("thumbnail") Coroutine { view: PKWebView -> view.thumbnail() }
      AsyncFunction("controlVideo") Coroutine { view: PKWebView, id: String, action: String, value: Double ->
        onMain { view.controlVideo(id, action, value) }
      }
      AsyncFunction("pauseOtherVideos") Coroutine { view: PKWebView ->
        onMain { view.pauseOtherVideos() }
      }

      AsyncFunction("loadUrl") Coroutine { view: PKWebView, url: String -> onMain { view.loadUrl(url) } }
      AsyncFunction("goBack") Coroutine { view: PKWebView -> onMain { view.goBack() } }
      AsyncFunction("goForward") Coroutine { view: PKWebView -> onMain { view.goForward() } }
      AsyncFunction("reload") Coroutine { view: PKWebView -> onMain { view.reload() } }
      AsyncFunction("stop") Coroutine { view: PKWebView -> onMain { view.stop() } }
      AsyncFunction("exitFullscreen") Coroutine { view: PKWebView -> onMain { view.exitFullscreen() } }
      AsyncFunction("setDesktopMode") Coroutine { view: PKWebView, enabled: Boolean ->
        onMain { view.setDesktopMode(enabled) }
      }
    }
  }

  private fun restoreFullscreenWindow() {
    val window = immersiveWindow ?: return
    immersiveWindow = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = previousCutoutMode }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = previousNavigationContrast
    }
    WindowCompat.getInsetsController(window, window.decorView).apply {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
      show(WindowInsetsCompat.Type.systemBars())
    }
  }
}
