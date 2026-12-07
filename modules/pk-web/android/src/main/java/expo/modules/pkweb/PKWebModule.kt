package expo.modules.pkweb

import android.content.Context
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class PKWebModule : Module() {
  private fun context(): Context =
    appContext.reactContext?.applicationContext ?: throw IllegalStateException("Application context is unavailable")

  private suspend fun <T> onMain(block: () -> T): T = withContext(Dispatchers.Main) { block() }

  override fun definition() = ModuleDefinition {
    Name("PKWeb")

    AsyncFunction("playVideo") Coroutine { url: String, referer: String, userAgent: String, cookies: String, resizeMode: String ->
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
      withContext(Dispatchers.Main) {
        suspendCancellableCoroutine<Map<String, Any>> { continuation ->
          try {
            PKVideoPlayer.show(activity, url, referer, userAgent, cookies, resizeMode) { started, mode ->
              if (continuation.isActive) continuation.resume(mapOf("started" to started, "resizeMode" to mode))
            }
          } catch (error: Exception) {
            if (continuation.isActive) continuation.resumeWithException(error)
          }
        }
      }
    }

    // A page player in fullscreen gets the whole screen: no status or
    // navigation bar, a swipe brings them back.
    AsyncFunction("setFullscreenBars") Coroutine { hidden: Boolean ->
      onMain {
        val window = appContext.currentActivity?.window ?: return@onMain
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        if (hidden) {
          controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
          controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
          controller.show(WindowInsetsCompat.Type.systemBars())
        }
      }
    }

    AsyncFunction("setPreferredColorScheme") Coroutine { scheme: String ->
      Gecko.setPreferredColorScheme(context(), scheme)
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
      Events("onNavigate", "onMessage")
      OnViewDestroys { it.close() }
      AsyncFunction("thumbnail") Coroutine { view: PKWebView -> view.thumbnail() }
      AsyncFunction("controlVideo") Coroutine { view: PKWebView, id: String, action: String, value: Double ->
        onMain { view.controlVideo(id, action, value) }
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
}
