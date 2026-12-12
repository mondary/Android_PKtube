package expo.modules.noutubeview

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.accessibility.CaptioningManager
import androidx.appcompat.app.AppCompatDelegate
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.jni.JavaScriptObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.Locale
import java.util.zip.ZipInputStream

class NouTubeViewModule : Module() {
  private val orientationHandler = Handler(Looper.getMainLooper())
  private var lastProxyKey: String? = null

  private fun ytDlp(): NouYtDlp {
    val context = appContext.reactContext?.applicationContext ?: throw Exception("Application context is unavailable")
    return NouYtDlp(context)
  }

  private fun applyProxy(settings: NouSettings) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
      nouController.log("proxy override is not supported")
      return
    }

    val proxyKey = NouProxy.webViewRule() ?: ""
    if (proxyKey == lastProxyKey) {
      return
    }
    lastProxyKey = proxyKey

    val executor = java.util.concurrent.Executor { command -> command.run() }
    if (settings.proxyEnabled && settings.proxyHost.isNotBlank()) {
      val proxyRule = NouProxy.webViewRule() ?: return
      val proxyConfig = ProxyConfig.Builder()
        .addProxyRule(proxyRule)
        .build()
      try {
        ProxyController.getInstance().setProxyOverride(proxyConfig, executor, Runnable {
          nouController.log("proxy override applied: $proxyRule")
        })
      } catch (e: Exception) {
        nouController.log("setProxyOverride failed: ${e.message}")
      }
    } else {
      try {
        ProxyController.getInstance().clearProxyOverride(executor, Runnable {
          nouController.log("proxy override cleared")
        })
      } catch (e: Exception) {
        nouController.log("clearProxyOverride failed: ${e.message}")
      }
    }
  }

  private var captioningManager: CaptioningManager? = null
  private var captioningListener: CaptioningManager.CaptioningChangeListener? = null

  private fun captioning(): CaptioningManager? {
    captioningManager?.let { return it }
    val context = appContext.reactContext ?: return null
    val manager = context.getSystemService(Context.CAPTIONING_SERVICE) as? CaptioningManager
    captioningManager = manager
    return manager
  }

  /**
   * The system caption preferences. `userStyle` always returns a fully
   * populated style (white on black when untouched), so the has*() guards keep
   * unset fields null and let the web side fall back to YouTube's own styling.
   */
  private fun readCaptionStyle(): Map<String, Any?> {
    val manager = captioning() ?: return mapOf("enabled" to false, "fontScale" to 1.0f)
    val style = manager.userStyle
    return mapOf(
      "enabled" to manager.isEnabled,
      "fontScale" to manager.fontScale,
      "locale" to manager.locale?.toLanguageTag(),
      "foregroundColor" to style.foregroundColor.takeIf { style.hasForegroundColor() },
      "backgroundColor" to style.backgroundColor.takeIf { style.hasBackgroundColor() },
      "windowColor" to style.windowColor.takeIf { style.hasWindowColor() },
      "edgeType" to style.edgeType.takeIf { style.hasEdgeType() },
      "edgeColor" to style.edgeColor.takeIf { style.hasEdgeColor() },
    )
  }

  private fun emitCaptionStyle() {
    sendEvent("captionStyle", readCaptionStyle())
  }

  init {
    nouController.logFn = { msg: String ->
      sendEvent("log", mapOf("msg" to msg))
    }
    nouController.sleepTimerEventFn = { payload ->
      sendEvent("sleepTimer", payload)
    }
    nouController.desktopModeEventFn = { desktopMode ->
      sendEvent("desktopMode", mapOf("desktopMode" to desktopMode))
    }
    // The app chrome has to get out of the way of the video while Android pins
    // the window (see NouPictureInPicture).
    NouPictureInPicture.emitEvent = { active ->
      sendEvent("pictureInPicture", mapOf("active" to active))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PKTube")

    Events("log", "sleepTimer", "downloadProgress", "captionStyle", "desktopMode", "pictureInPicture", "feedNotificationOpened", "updateProgress")

    OnNewIntent { intent ->
      if (NouNotifications.takeFeedTap(intent)) {
        sendEvent("feedNotificationOpened", mapOf<String, Any>())
      }
    }

    OnCreate {
      orientationHandler.post {
        (appContext.reactContext ?: appContext.currentActivity)?.let {
          NouOrientationPreferences.restore(it)
        }
        appContext.currentActivity?.let { activity ->
          nouOrientationPolicy.reapplyForced { activity.requestedOrientation = it }
        }
      }
      appContext.reactContext?.applicationContext?.let { NouDiscord.init(it) }
      val manager = captioning() ?: return@OnCreate
      val listener = object : CaptioningManager.CaptioningChangeListener() {
        override fun onEnabledChanged(enabled: Boolean) = emitCaptionStyle()
        override fun onUserStyleChanged(userStyle: CaptioningManager.CaptionStyle) = emitCaptionStyle()
        override fun onFontScaleChanged(fontScale: Float) = emitCaptionStyle()
        override fun onLocaleChanged(locale: java.util.Locale?) = emitCaptionStyle()
      }
      manager.addCaptioningChangeListener(listener)
      captioningListener = listener
    }

    OnDestroy {
      NouProxy.close()
      captioningListener?.let { captioningManager?.removeCaptioningChangeListener(it) }
      captioningListener = null
      captioningManager = null
    }

    OnActivityEntersForeground {
      orientationHandler.post {
        appContext.currentActivity?.let { activity ->
          nouOrientationPolicy.reapplyForced { activity.requestedOrientation = it }
        }
      }
    }

    Function("areNotificationsEnabled") {
      val context = appContext.reactContext
      context != null && NouNotifications.areEnabled(context)
    }

    // Resolves to whether notifications may be posted; Android 13 and later ask the user first.
    AsyncFunction("requestNotificationPermission") { promise: Promise ->
      val context = appContext.reactContext
      val permissions = appContext.permissions
      if (context == null) {
        promise.resolve(false)
      } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || permissions == null) {
        promise.resolve(NouNotifications.areEnabled(context))
      } else {
        permissions.askForPermissions(
          { promise.resolve(NouNotifications.areEnabled(context)) },
          Manifest.permission.POST_NOTIFICATIONS
        )
      }
    }

    Function("postNotification") { channelId: String, channelName: String, id: Int, title: String, body: String ->
      val context = appContext.reactContext
      try {
        context != null && NouNotifications.post(context, channelId, channelName, id, title, body)
      } catch (e: Exception) {
        nouController.log("postNotification failed: ${e.message}")
        false
      }
    }

    // A cold start from a feed notification tap, which OnNewIntent doesn't see.
    Function("takeFeedNotificationLaunch") {
      NouNotifications.takeFeedTap(appContext.currentActivity?.intent)
    }

    Function("getSystemCaptionStyle") {
      readCaptionStyle()
    }

    Function("isSystemDesktopMode") {
      isSystemDesktopMode(appContext.currentActivity ?: appContext.reactContext)
    }

    Function("setWebDarkMode") { enabled: Boolean ->
      NouWebView.forceDark = enabled
    }

    Function("setTheme") { theme: String? ->
      var mode = AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
      if (theme == "dark") {
        mode = AppCompatDelegate.MODE_NIGHT_YES
      } else if (theme == "light") {
        mode = AppCompatDelegate.MODE_NIGHT_NO
      }
      AppCompatDelegate.setDefaultNightMode(mode)
    }

    Function("exit") {
      nouController.exit()
    }

    Function("setSettings") { settings: NouSettings ->
      orientationHandler.post {
        (appContext.reactContext ?: appContext.currentActivity)?.let {
          NouOrientationPreferences.save(it, settings.forceLandscape)
        }
        nouOrientationPolicy.update(settings.forceLandscape) { orientation ->
          appContext.currentActivity?.requestedOrientation = orientation
        }
      }
      NouProxy.update(settings)
      NouAdBlock.update(settings)
      NouDiscord.update(settings)
      applyProxy(settings)
      if (NouMediaButtons.update(settings)) {
        nouController.refreshMediaNotification()
      }
    }

    AsyncFunction("fetchFeed") Coroutine { url: String ->
      return@Coroutine fetchFeed(url)
    }

    Function("setLocaleStrings") { v: JavaScriptObject ->
      v.getPropertyNames().forEach {
        nouController.i18nStrings[it] = v[it]!!.getString()
      }
    }

    AsyncFunction("setSleepTimer") { durationMs: Long ->
      nouController.setSleepTimer(durationMs)
    }

    AsyncFunction("clearSleepTimer") {
      nouController.clearSleepTimer()
    }

    AsyncFunction("getSleepTimerRemainingMs") {
      nouController.getSleepTimerRemainingMs()
    }

    AsyncFunction("extractTakeoutCsvFiles") { uri: String ->
      extractTakeoutCsvFiles(uri)
    }

    AsyncFunction("listFormats") Coroutine { url: String, useCookies: Boolean ->
      return@Coroutine ytDlp().listFormats(url, useCookies)
    }

    AsyncFunction("downloadVideo") Coroutine { url: String, formatId: String, outputDir: String, useCookies: Boolean ->
      try {
        val result = ytDlp().downloadVideo(url, formatId, outputDir, useCookies, onProgress = { progress, etaInSeconds, line ->
          sendEvent("downloadProgress", mapOf(
            "url" to url,
            "progress" to progress,
            "eta" to etaInSeconds,
            "line" to line,
            "done" to false,
            "error" to false
          ))
        })

        sendEvent("downloadProgress", mapOf(
          "url" to url,
          "progress" to 100f,
          "eta" to 0L,
          "line" to if (result.lastLine.isNotBlank()) result.lastLine else nouController.t("download_complete"),
          "done" to true,
          "error" to false,
          "filePath" to result.savedPath
        ))
      } catch (e: Throwable) {
        // Errors too: without this terminal event the download stays on "Starting..." forever.
        sendEvent("downloadProgress", mapOf(
          "url" to url,
          "progress" to 0f,
          "eta" to 0L,
          "line" to (e.message ?: nouController.t("download_failed")),
          "done" to true,
          "error" to true
        ))
        throw e
      }
    }

    // A stream detected in the browser, saved with the headers its page sends.
    // yt-dlp merges HLS and DASH; a direct file is saved as it is.
    AsyncFunction("downloadStream") Coroutine { url: String, referer: String, userAgent: String, cookies: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Application context unavailable")
      val notification = StreamDownloadNotification(context, url)
      notification.progress(Float.NaN)
      val headers = buildMap {
        if (referer.isNotBlank()) put("Referer", referer)
        if (userAgent.isNotBlank()) put("User-Agent", userAgent)
        if (cookies.isNotBlank()) put("Cookie", cookies)
      }
      try {
        val result = ytDlp().downloadVideo(
          url,
          "best",
          android.os.Environment.DIRECTORY_DOWNLOADS,
          false,
          { progress, etaInSeconds, line ->
            notification.progress(progress)
            sendEvent("downloadProgress", mapOf(
              "url" to url,
              "progress" to progress,
              "eta" to etaInSeconds,
              "line" to line,
              "done" to false,
              "error" to false
            ))
          },
          headers,
        )
        notification.complete(result.savedPath)
        sendEvent("downloadProgress", mapOf(
          "url" to url,
          "progress" to 100f,
          "eta" to 0L,
          "line" to if (result.lastLine.isNotBlank()) result.lastLine else nouController.t("download_complete"),
          "done" to true,
          "error" to false,
          "filePath" to result.savedPath
        ))
        mapOf("savedPath" to result.savedPath)
      } catch (e: Throwable) {
        notification.fail()
        sendEvent("downloadProgress", mapOf(
          "url" to url,
          "progress" to 0f,
          "eta" to 0L,
          "line" to (e.message ?: nouController.t("download_failed")),
          "done" to true,
          "error" to true
        ))
        throw e
      }
    }

    // A direct file the player already reads: buffer the whole stream with the
    // same headers, then publish it once complete. yt-dlp remains the fallback
    // when the site refuses even the player's own request.
    AsyncFunction("downloadStreamDirect") Coroutine { url: String, title: String, referer: String, userAgent: String, cookies: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Application context unavailable")
      val notification = StreamDownloadNotification(context, url)
      notification.progress(Float.NaN)
      val result = NouStreamDownload(context).download(url, title, referer, userAgent, cookies) { progress, etaInSeconds, line ->
        notification.progress(progress)
        sendEvent("downloadProgress", mapOf(
          "url" to url,
          "progress" to progress,
          "eta" to etaInSeconds,
          "line" to line,
          "done" to false,
          "error" to false
        ))
      }
      notification.complete(result.savedPath)
      sendEvent("downloadProgress", mapOf(
        "url" to url,
        "progress" to 100f,
        "eta" to 0L,
        "line" to nouController.t("download_complete"),
        "done" to true,
        "error" to false,
        "filePath" to result.savedPath
      ))
      mapOf("savedPath" to result.savedPath)
    }

    AsyncFunction("openFile") { path: String ->
      val context = appContext.reactContext ?: throw Exception("Application context is unavailable")
      val uri = if (path.startsWith("content://") || path.startsWith("file://")) {
        Uri.parse(path)
      } else {
        Uri.fromFile(File(path))
      }
      val mimeType = context.contentResolver.getType(uri) ?: "video/*"
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mimeType)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    }

    AsyncFunction("getDownloadsPath") {
      android.os.Environment.DIRECTORY_DOWNLOADS
    }

    AsyncFunction("updateYtDlp") {
      ytDlp().update()
    }

    // Checks only: no download, no installer. The update dialog shows the
    // changelog and lets the user start the download explicitly.
    AsyncFunction("checkForUpdate") Coroutine { channel: String? ->
      val context = appContext.reactContext ?: throw Exception("Application context is unavailable")
      val release = NouUpdater.latestRelease(channel == "dev")
        ?: return@Coroutine mapOf("status" to "not-available")
      if (!NouUpdater.isNewer(release.version, NouUpdater.currentVersion(context))) {
        return@Coroutine mapOf("status" to "not-available", "version" to release.version)
      }
      mapOf(
        "status" to "available",
        "version" to release.version,
        "notes" to release.notes,
        "size" to release.size,
        "url" to release.apkUrl,
      )
    }

    AsyncFunction("downloadUpdate") Coroutine { channel: String? ->
      // A release can be announced before its APK is online. The raw bridge
      // rejection would name the internal module; the app shows a sentence.
      try {
        val context = appContext.reactContext ?: throw Exception("Application context is unavailable")
        val release = NouUpdater.latestRelease(channel == "dev")
          ?: return@Coroutine mapOf("status" to "not-available")
        if (!NouUpdater.isNewer(release.version, NouUpdater.currentVersion(context))) {
          return@Coroutine mapOf("status" to "not-available", "version" to release.version)
        }
        val file = NouUpdater.download(context, release.apkUrl) { percent ->
          sendEvent("updateProgress", mapOf("progress" to percent, "version" to release.version))
        }
        mapOf("status" to "downloaded", "version" to release.version, "size" to file.length())
      } catch (error: Exception) {
        Log.w("PKTube", "update download failed", error)
        val french = Locale.getDefault().language == "fr"
        mapOf(
          "status" to "error",
          "message" to if (french) {
            "La mise à jour n'est pas encore disponible. Réessayez dans un instant."
          } else {
            "The update is not available yet. Try again in a moment."
          },
        )
      }
    }

    AsyncFunction("installUpdate") Coroutine { ->
      val context = appContext.reactContext ?: throw Exception("Application context is unavailable")
      val file = java.io.File(context.cacheDir, "pktube-update.apk")
      if (!file.exists()) throw Exception("Aucune mise à jour téléchargée")
      withContext(Dispatchers.Main) {
        NouUpdater.install(context, file)
      }
      mapOf("status" to "installing")
    }

    // The header button on Android: the same entry the home gesture uses, but
    // asked for while the activity is still resumed.
    AsyncFunction("enterPictureInPicture") Coroutine { ->
      withContext(Dispatchers.Main) {
        val activity = appContext.currentActivity ?: throw Exception("Activity is unavailable")
        NouPictureInPicture.enter(activity)
      }
      mapOf("status" to "entering")
    }

    AsyncFunction("translateText") Coroutine { text: String, targetLanguage: String ->
      return@Coroutine NouTranslation.translateText(text, targetLanguage)
    }

    Function("getTranslationSupportedLanguages") {
      NouTranslation.getSupportedLanguages()
    }

    // Resolves once the login screen is closed, with or without a token.
    AsyncFunction("discordLogin") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(mapOf("loggedIn" to NouDiscord.isLoggedIn()))
        return@AsyncFunction
      }
      // A request still waiting on the login screen is answered by this one.
      val previous = NouDiscord.onLoginFinished
      NouDiscord.onLoginFinished = {
        previous?.invoke()
        promise.resolve(mapOf("loggedIn" to NouDiscord.isLoggedIn()))
      }
      activity.startActivity(Intent(activity, DiscordLoginActivity::class.java))
    }

    Function("discordLogout") {
      NouDiscord.logout()
    }

    Function("getDiscordStatus") {
      mapOf("loggedIn" to NouDiscord.isLoggedIn())
    }

    AsyncFunction("castWithWebVideoCaster") { url: String ->
      val id = youtubeVideoId(Uri.parse(url)) ?: throw IllegalArgumentException("Expected a YouTube video")
      val activity = appContext.currentActivity ?: throw IllegalStateException("Activity is unavailable")
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(Uri.parse("https://www.youtube.com/watch?v=$id"), "video/*")
        setPackage("com.instantbits.cast.webvideo")
      }
      try {
        activity.startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    // The page owns the local history and bookmarks; Android Auto reads the
    // snapshot kept by the media browser service (see NouMediaLibrary).
    Function("setMediaLibrary") { json: String ->
      appContext.reactContext?.let { NouMediaLibrary.update(it, json) }
    }

    View(NouTubeView::class) {
      OnViewDestroys { view: NouTubeView ->
        view.destroyService()
      }

      Prop("scriptOnStart") { view: NouTubeView, script: String ->
        view.setScriptOnStart(script)
      }

      Prop("userScriptsOnStart") { view: NouTubeView, scripts: List<String> ->
        view.setUserScriptsOnStart(scripts)
      }

      Prop("useragent") { view: NouTubeView, ua: String ->
        view.webView.setUserAgent(ua)
      }

      Prop("pullToRefreshEnabled") { view: NouTubeView, enabled: Boolean ->
        view.setPullToRefreshEnabled(enabled)
      }

      Prop("recoverBlankHome") { view: NouTubeView, enabled: Boolean ->
        view.recoverBlankHome = enabled
      }

      Prop("textZoom") { view: NouTubeView, zoom: Int ->
        view.setTextZoom(zoom)
      }

      Events("onLoad", "onMessage")

      AsyncFunction("clearData") { view: NouTubeView -> view.clearData() }

      AsyncFunction("executeJavaScript") Coroutine
        { view: NouTubeView, script: String ->
          return@Coroutine view.webView.eval(script)
        }

      // Same as executeJavaScript, except an expression that evaluates to a promise is awaited
      // instead of coming back as the JSON of a promise, which is "{}".
      AsyncFunction("executeJavaScriptAsync") Coroutine
        { view: NouTubeView, script: String ->
          return@Coroutine view.evalAwait(script)
        }

      AsyncFunction("goBack") { view: NouTubeView ->
        val webView = view.webView
        if (webView.canGoBack()) {
          webView.goBack()
        } else {
          view.currentActivity?.finish()
        }
      }

      AsyncFunction("loadUrl") { view: NouTubeView, url: String, startScript: String? ->
        view.loadUrl(url, startScript)
      }

      AsyncFunction("loadInitialUrl") { view: NouTubeView, url: String ->
        view.loadInitialUrl(url)
      }

      AsyncFunction("reload") { view: NouTubeView ->
        view.reloadPage()
      }

      AsyncFunction("claimMediaSession") { view: NouTubeView ->
        view.claimMediaSession()
      }

      // Draws the car's like button from what the page reports.
      AsyncFunction("setLiked") { value: Boolean ->
        nouController.service?.setLiked(value)
      }

      AsyncFunction("advanceCarQueue") { videoId: String ->
        nouController.service?.advanceCarQueue(videoId) ?: false
      }
    }
  }

  private fun fetchFeed(url: String): Map<String, Any> {
    val parsed = java.net.URL(url)
    val proxy = NouProxy.javaProxy()
    val connection = (if (proxy != null) parsed.openConnection(proxy) else parsed.openConnection())
      as java.net.HttpURLConnection
    connection.connectTimeout = 10000
    connection.readTimeout = 10000
    connection.requestMethod = "GET"
    try {
      val status = connection.responseCode
      val ok = status in 200..299
      val stream = if (ok) connection.inputStream else (connection.errorStream ?: connection.inputStream)
      val body = stream.bufferedReader().use { it.readText() }
      return mapOf(
        "ok" to ok,
        "status" to status,
        "statusText" to (connection.responseMessage ?: ""),
        "body" to body,
      )
    } finally {
      connection.disconnect()
    }
  }

  private fun extractTakeoutCsvFiles(uri: String): List<Map<String, String>> {
    val cacheDir = requireNotNull(appContext.reactContext?.cacheDir) { "Cache directory is unavailable" }
    val importDir = File(cacheDir, "takeout-import-${System.currentTimeMillis()}").apply { mkdirs() }
    val results = mutableListOf<Map<String, String>>()

    openInputStream(uri).use { input ->
      ZipInputStream(input.buffered()).use { zip ->
        var entry = zip.nextEntry
        while (entry != null) {
          if (!entry.isDirectory) {
            val slugs = entry.name.split("/")
            val basename = slugs.lastOrNull()
            // Folder names inside Takeout are localized; importCsv (JS side)
            // detects the CSV type by row shape, so extract every .csv.
            if (basename != null && basename.endsWith(".csv", ignoreCase = true)) {
              val output = uniqueFile(importDir, basename)
              FileOutputStream(output).use { out ->
                zip.copyTo(out, DEFAULT_BUFFER_SIZE)
              }
              results.add(
                mapOf(
                  "name" to basename,
                  "uri" to Uri.fromFile(output).toString(),
                ),
              )
            }
          }
          zip.closeEntry()
          entry = zip.nextEntry
        }
      }
    }

    return results
  }

  private fun openInputStream(uri: String): InputStream {
    val parsedUri = Uri.parse(uri)
    if (parsedUri.scheme == "file" || parsedUri.scheme == null) {
      return FileInputStream(requireNotNull(parsedUri.path) { "Invalid file path: $uri" })
    }

    val resolver = requireNotNull(appContext.reactContext?.contentResolver) { "Content resolver is unavailable" }
    return requireNotNull(resolver.openInputStream(parsedUri)) { "Unable to open URI: $uri" }
  }

  private fun uniqueFile(dir: File, name: String): File {
    val dotIndex = name.lastIndexOf('.')
    val stem = if (dotIndex > 0) name.substring(0, dotIndex) else name
    val ext = if (dotIndex > 0) name.substring(dotIndex) else ""
    var candidate = File(dir, name)
    var index = 1
    while (candidate.exists()) {
      candidate = File(dir, "$stem-$index$ext")
      index += 1
    }
    return candidate
  }
}
