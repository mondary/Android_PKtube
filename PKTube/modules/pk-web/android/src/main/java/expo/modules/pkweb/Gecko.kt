package expo.modules.pkweb

import android.content.Context
import android.util.Log
import java.util.WeakHashMap
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal const val PKWEB_TAG = "PKWeb"

/**
 * Waits for a Gecko result. Gecko delivers to the Looper of the thread that subscribes,
 * so the subscription is always made on the main thread.
 */
@Suppress("UNCHECKED_CAST")
internal suspend fun <T> GeckoResult<T>.await(): T = withContext(Dispatchers.Main) {
  suspendCancellableCoroutine { continuation ->
    accept(
      { value -> if (continuation.isActive) continuation.resume(value as T) },
      { error -> if (continuation.isActive) continuation.resumeWithException(error ?: IllegalStateException("Gecko error")) },
    )
  }
}

internal data class InstalledExtension(
  val id: String,
  val name: String,
  val version: String,
  val description: String,
  val builtIn: Boolean,
) {
  fun toMap(): Map<String, Any> = mapOf(
    "id" to id,
    "name" to name,
    "version" to version,
    "description" to description,
    "builtIn" to builtIn,
  )
}

internal fun WebExtension.describe(): InstalledExtension {
  val data = metaData
  return InstalledExtension(
    id = id ?: "",
    name = data?.name ?: id ?: "",
    version = data?.version ?: "",
    description = data?.description ?: "",
    builtIn = isBuiltIn,
  )
}

/** Extensions can only come from the add-on store, which signs them for Gecko. */
private fun isStoreUrl(url: String): Boolean {
  val host = android.net.Uri.parse(url).host?.lowercase() ?: return false
  return android.net.Uri.parse(url).scheme == "https" &&
    (host == "addons.mozilla.org" || host.endsWith(".addons.mozilla.org"))
}

/** One Gecko engine per process: the runtime can only be created once. Must be called on the main thread. */
internal object Gecko {
  private const val VIDEO_EXTENSION_ID = "pktube-video-detector@mondary.com"
  private const val VIDEO_EXTENSION_URI = "resource://android/assets/extensions/pktube-video-detector/"
  // GeckoView only accepts native app identifiers matching /^\w+(\.\w+)*$/: no hyphens.
  private const val VIDEO_NATIVE_APP = "pktube_video_detector"
  @Volatile private var runtime: GeckoRuntime? = null
  private var videoExtension: WebExtension? = null
  // Gecko calls the delegates from its own thread while the view control comes
  // from the main one; both maps are read and written under this lock.
  private val lock = Any()
  private val videoSessions = WeakHashMap<GeckoSession, (String, String, String) -> Unit>()
  private val players = LinkedHashMap<String, WebExtension.Port>()
  private val videoMessageDelegate = object : WebExtension.MessageDelegate {
    override fun onConnect(port: WebExtension.Port) {
      val session = port.sender.session
      val id = UUID.randomUUID().toString()
      val accepted = synchronized(lock) {
        val callback = session?.let(videoSessions::get)
        if (port.name != VIDEO_NATIVE_APP || callback == null ||
            players.values.count { it.sender.session === session } >= 40
        ) {
          false
        } else {
          players[id] = port
          true
        }
      }
      if (!accepted) {
        port.disconnect()
        return
      }
      port.setDelegate(object : WebExtension.PortDelegate {
        override fun onPortMessage(message: Any, port: WebExtension.Port) {
          if (message !is String) return
          val payload = runCatching { JSONObject(message) }.getOrNull()
          val callback = synchronized(lock) { session?.let(videoSessions::get) }
          when (payload?.optString("kind")) {
            // The live position the controls draw their progress bar from.
            "state" -> callback?.invoke("site-state", id, message)
            "fullscreen" -> callback?.invoke("site-fullscreen", id, "")
            "fullscreen-exit" -> callback?.invoke("site-fullscreen-exit", id, "")
            // A pinch that reached an end of its range: whole picture or screen filled.
            "fit" -> callback?.invoke("site-fit", id, payload.optInt("fit").toString())
            "title" -> callback?.invoke("site-player", id, payload.optString("title").take(180))
            "audible" -> callback?.invoke(
              "site-audible",
              id,
              (if (payload.optBoolean("playing")) "1" else "0") + (if (payload.optBoolean("muted")) "1" else "0"),
            )
            // Content scripts from before the envelope only sent their title.
            else -> callback?.invoke("site-player", id, message.take(180))
          }
        }
        override fun onDisconnect(port: WebExtension.Port) {
          val callback = synchronized(lock) {
            players.remove(id)
            session?.let(videoSessions::get)
          }
          callback?.invoke("remove-player", id, "")
        }
      })
    }

    override fun onMessage(
      nativeApp: String,
      message: Any,
      sender: WebExtension.MessageSender,
    ): GeckoResult<Any> {
      if (nativeApp == VIDEO_NATIVE_APP && message is String) {
        runCatching {
          val payload = JSONObject(message)
          val callback = synchronized(lock) { sender.session?.let(videoSessions::get) }
          val url = payload.optString("url")
          if (!url.startsWith("https://") && !url.startsWith("http://")) return@runCatching
          // The player needs the context the page's own player would send.
          val meta = JSONObject()
            .put("title", payload.optString("title"))
            .put("referer", payload.optString("pageUrl"))
            .put("cookies", payload.optString("cookies"))
            .put("userAgent", payload.optString("userAgent"))
          // Content scripts always carry their session; only background scripts would not.
          callback?.invoke("video", url, meta.toString())
        }.onFailure { Log.w(PKWEB_TAG, "invalid video detector message", it) }
      }
      return GeckoResult.fromValue(true)
    }
  }

  fun get(context: Context): GeckoRuntime = runtime ?: synchronized(this) {
    runtime ?: GeckoRuntime.create(
      context.applicationContext,
      GeckoRuntimeSettings.Builder()
        .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM)
        .build(),
      ).also { created ->
      // The user chooses extensions from PKTube's own manager, so the engine's
      // permission prompts are answered here rather than by a second dialog.
      created.webExtensionController.promptDelegate = object : WebExtensionController.PromptDelegate {
        override fun onInstallPromptRequest(
          extension: WebExtension,
          permissions: Array<out String>,
          origins: Array<out String>,
          callback: Array<out String>,
        ): GeckoResult<WebExtension.PermissionPromptResponse> =
          GeckoResult.fromValue(WebExtension.PermissionPromptResponse(true, false, false))

        override fun onUpdatePrompt(
          extension: WebExtension,
          permissions: Array<out String>,
          origins: Array<out String>,
          callback: Array<out String>,
        ): GeckoResult<AllowOrDeny> = GeckoResult.deny()

        override fun onOptionalPrompt(
          extension: WebExtension,
          permissions: Array<out String>,
          origins: Array<out String>,
          callback: Array<out String>,
        ): GeckoResult<AllowOrDeny> = GeckoResult.deny()
      }
      created.webExtensionController.ensureBuiltIn(VIDEO_EXTENSION_URI, VIDEO_EXTENSION_ID).accept(
        { extension ->
          if (extension == null) {
            Log.w(PKWEB_TAG, "video detector extension unavailable")
          } else {
            videoExtension = extension
            synchronized(lock) {
              videoSessions.keys.forEach { it.webExtensionController.setMessageDelegate(extension, videoMessageDelegate, VIDEO_NATIVE_APP) }
            }
            Log.i(PKWEB_TAG, "video detector extension ready")
          }
        },
        { error -> Log.w(PKWEB_TAG, "video detector extension unavailable", error) },
      )
      runtime = created
      Log.i(PKWEB_TAG, "Gecko runtime ready")
    }
  }

  fun controlVideo(session: GeckoSession, id: String, action: String, value: Double): Boolean {
    val port = synchronized(lock) {
      players[id]?.takeIf { it.sender.session === session }
    } ?: return false
    port.postMessage(JSONObject().put("action", action).put("value", value))
    return true
  }

  /** Pauses every page video the detector attached, across every open tab. */
  fun pauseAllSessions() {
    val ports = synchronized(lock) { players.values.toList() }
    ports.forEach { port ->
      try {
        port.postMessage(JSONObject().put("action", "pause").put("value", 0))
      } catch (_: Exception) {
        // The port is closing; the page's own pause event follows.
      }
    }
  }

  /** Pauses every tab except the one asking, so a new page can take over. */
  fun pauseOtherSessions(session: GeckoSession) {
    val ports = synchronized(lock) { players.values.filter { it.sender.session !== session } }
    ports.forEach { port ->
      try {
        port.postMessage(JSONObject().put("action", "pause").put("value", 0))
      } catch (_: Exception) {
      }
    }
  }

  fun registerVideoSession(session: GeckoSession, callback: (String, String, String) -> Unit) {
    synchronized(lock) {
      videoSessions[session] = callback
      videoExtension?.let { session.webExtensionController.setMessageDelegate(it, videoMessageDelegate, VIDEO_NATIVE_APP) }
    }
  }

  fun unregisterVideoSession(session: GeckoSession) {
    val stale = synchronized(lock) {
      videoSessions.remove(session)
      val ports = players.values.filter { it.sender.session === session }
      players.values.removeAll(ports.toSet())
      ports
    }
    stale.forEach { it.disconnect() }
  }

  suspend fun setPreferredColorScheme(context: Context, scheme: String) = withRuntime(context) {
    it.settings.setPreferredColorScheme(
      when (scheme) {
        "dark" -> GeckoRuntimeSettings.COLOR_SCHEME_DARK
        "light" -> GeckoRuntimeSettings.COLOR_SCHEME_LIGHT
        else -> GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM
      },
    )
    Unit
  }

  private suspend fun <T> withRuntime(context: Context, block: suspend (GeckoRuntime) -> T): T =
    withContext(Dispatchers.Main) { block(get(context)) }

  suspend fun list(context: Context): List<InstalledExtension> = withRuntime(context) {
    it.webExtensionController.list().await().map { ext -> ext.describe() }
  }

  /** Installs an extension the first time only, so an offline start can simply retry later. */
  suspend fun ensure(context: Context, url: String, id: String): Boolean = withRuntime(context) { engine ->
    val controller = engine.webExtensionController
    if (controller.list().await().any { it.id == id }) return@withRuntime false
    install(engine, url)
    true
  }

  suspend fun install(context: Context, url: String): Map<String, Any> = withRuntime(context) {
    require(isStoreUrl(url)) { "PKTube only installs extensions from addons.mozilla.org" }
    install(it, url).toMap()
  }

  private suspend fun install(engine: GeckoRuntime, url: String): InstalledExtension {
    val installed = try {
      engine.webExtensionController.install(url).await()
    } catch (error: WebExtension.InstallException) {
      throw IllegalStateException("Installation failed (code ${error.code})")
    }
    Log.i(PKWEB_TAG, "extension installed: ${installed.id} ${installed.metaData?.version}")
    return installed.describe()
  }

  suspend fun uninstall(context: Context, id: String): Boolean = withRuntime(context) {
    change(it, id) { controller, extension -> controller.uninstall(extension).await() }
    true
  }

  suspend fun enable(context: Context, id: String): Boolean = withRuntime(context) {
    change(it, id) { controller, extension -> controller.enable(extension, 1).await() }
    true
  }

  suspend fun disable(context: Context, id: String): Boolean = withRuntime(context) {
    change(it, id) { controller, extension -> controller.disable(extension, 1).await() }
    true
  }

  private suspend fun change(
    engine: GeckoRuntime,
    id: String,
    action: suspend (WebExtensionController, WebExtension) -> Any?,
  ) {
    val controller = engine.webExtensionController
    val extension = controller.list().await().firstOrNull { it.id == id }
      ?: throw IllegalStateException("Extension not found")
    action(controller, extension)
  }

  /** Asks the store for newer versions of every installed extension. */
  suspend fun updateAll(context: Context): List<Map<String, Any>> = withRuntime(context) { engine ->
    val controller = engine.webExtensionController
    controller.list().await().filter { !it.isBuiltIn }.map { extension ->
      val error = try {
        controller.update(extension).await()
        ""
      } catch (failure: Exception) {
        failure.message ?: failure.javaClass.simpleName
      }
      mapOf(
        "id" to (extension.id ?: ""),
        "name" to (extension.metaData?.name ?: extension.id ?: ""),
        "version" to (extension.metaData?.version ?: ""),
        "error" to error,
      )
    }
  }
}
