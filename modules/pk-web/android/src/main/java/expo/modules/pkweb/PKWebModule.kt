package expo.modules.pkweb

import android.content.Context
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

    AsyncFunction("playVideo") Coroutine { url: String, referer: String ->
      onMain {
        val activity = appContext.currentActivity ?: throw IllegalStateException("Activity unavailable")
        PKVideoPlayer.show(activity, url, referer)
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
