package expo.modules.pkweb

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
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
import org.json.JSONObject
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

/** Where a resumed film is taken up, where the corner player rests, and how its gestures behave. */
class PKPlayOptions : Record {
  @Field var startPositionMs: Double = 0.0
  @Field var miniX: Double = 1.0
  @Field var miniY: Double = 1.0
  /** Off turns the swipe gestures off, as the fullscreen gestures of YouTube. */
  @Field var gestures: Boolean = true
  /** The zones the user set for both players: where each side zone ends or starts, in percent of the width. */
  @Field var gestureLeftEnd: Double = 40.0
  @Field var gestureRightStart: Double = 60.0
  /** What each side adjusts: "brightness", "volume" or "none". */
  @Field var gestureLeftAction: String = "brightness"
  @Field var gestureRightAction: String = "volume"
  /** "center" for the square readout, "sides" for the gauges beside the finger, "top" for the pill under the toolbar. */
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
              activity, sources, initialIndex, zoom, bufferMinutes, cacheMb, prefetchMinutes, options,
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

    // Casting, without any Google Cast SDK: PKTube finds the receivers itself.
    AsyncFunction("castDevices") Coroutine { -> onMain { PKCast.devices() } }
    AsyncFunction("castScan") Coroutine { start: Boolean -> onMain { PKCast.scan(context(), start) } }
    // A stream goes to the Cast or DLNA receiver of the chosen device. The
    // page's Referer, user agent and cookies travel with it: the local proxy
    // replays them, which a receiver cannot do on its own.
    AsyncFunction("castVideo") Coroutine { url: String, title: String, positionMs: Double, rate: Double, deviceId: String, referer: String, userAgent: String, optionsJson: String ->
      val options = runCatching { JSONObject(optionsJson) }.getOrElse { JSONObject() }
      withContext(PKCast.dispatcher) {
        PKCast.cast(context(), deviceId, url, title, positionMs, rate, referer, userAgent, options.optString("cookies"),
          options.optInt("bufferMinutes", 5), options.optInt("cacheMb", 0), options.optInt("prefetchMinutes", 10))
      }
    }
    // A YouTube video goes to YouTube's own receiver, over CASTV2 or DIAL.
    AsyncFunction("castYouTube") Coroutine { videoId: String, title: String, positionSec: Double, listId: String, deviceId: String, audio: String ->
      withContext(PKCast.dispatcher) { PKCast.castYouTube(context(), deviceId, videoId, title, positionSec, listId, audio) }
    }
    AsyncFunction("castTrack") Coroutine { source: String, kind: String, trackId: String ->
      withContext(PKCast.dispatcher) { PKCast.selectTrack(source, kind, trackId) }
    }

    AsyncFunction("castStatus") Coroutine { ->
      withContext(PKCast.dispatcher) { PKCast.status() }
    }
    AsyncFunction("castControl") Coroutine { action: String, value: Double ->
      withContext(PKCast.dispatcher) { PKCast.control(action, value) }
    }

    // WVC Receiver uses the companion sender, not CASTV2. Address that package explicitly;
    // never expose the stream's private cookies or launch a generic intent chooser.
    AsyncFunction("openWebVideoCaster") Coroutine { url: String, title: String, referer: String, userAgent: String ->
      onMain {
        val activity = appContext.currentActivity ?: return@onMain false
        val uri = Uri.parse(url)
        if (uri.scheme != "https" && uri.scheme != "http") return@onMain false
        val headers = Bundle().apply {
          if (referer.isNotBlank()) putString("Referer", referer)
          if (userAgent.isNotBlank()) putString("User-Agent", userAgent)
        }
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "video/*")
          setPackage("com.instantbits.cast.webvideo")
          putExtra("title", title)
          putExtra("android.media.intent.extra.HTTP_HEADERS", headers)
          putExtra("secure_uri", true)
        }
        try {
          activity.startActivity(intent)
          true
        } catch (_: ActivityNotFoundException) {
          false
        }
      }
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
