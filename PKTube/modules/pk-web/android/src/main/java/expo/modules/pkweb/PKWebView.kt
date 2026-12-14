package expo.modules.pkweb

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.graphics.Bitmap
import android.graphics.Color
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.text.InputType
import android.util.Log
import android.util.Base64
import android.view.View
import android.widget.Toast
import java.io.ByteArrayOutputStream
import java.util.Locale
import kotlin.math.abs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.webkit.MimeTypeMap
import android.view.MotionEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat.MediaStyle
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.MediaSession
import org.mozilla.geckoview.WebResponse

private typealias PromptResponse = GeckoSession.PromptDelegate.PromptResponse

private val STREAM_URL = Regex("\\.(m3u8|mpd|mp4|m4v|webm|mov|mkv|flv|avi|m4a|mp3|aac|ogg|opus|wav)(?:[?#]|$)", RegexOption.IGNORE_CASE)

/**
 * A web page on the Firefox engine. Unlike the YouTube WebView, this one runs real
 * extensions (ad blockers included) and is used for every other site.
 */
class PKWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext), MediaSession.Delegate {
  private val onNavigate by EventDispatcher()
  private val onMessage by EventDispatcher()
  private val onOpenLink by EventDispatcher()

  // Subclassed only so the keyboard treats the page as a text field.
  private inner class Engine(context: Context) : GeckoView(context) {
    override fun onCheckIsTextEditor(): Boolean = session?.textInput?.view === this

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? =
      session?.textInput?.onCreateInputConnection(outAttrs)
  }

  private val runtime = Gecko.get(context.applicationContext)
  // A TextureView composes with the RN overlays (toolbar, share chip, corner
  // player) and can be scaled; a SurfaceView would sit behind the window and
  // be hidden by the app's own backgrounds.
  private fun createBrowser() = Engine(activity() ?: context).apply {
    id = View.generateViewId()
    setAutofillEnabled(true)
    importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
    setViewBackend(GeckoView.BACKEND_TEXTURE_VIEW)
    setOnTouchListener { _, event ->
      followsTouch(event)
      false
    }
  }
  private var browser = createBrowser()

  companion object {
    private const val MEDIA_CHANNEL_ID = "browser-media"
    private const val MEDIA_NOTIFICATION_ID = 424243
  }

  // The shade's media notification for the page's own player (X, Instagram,
  // Facebook...): working pause/resume and stop, and tapping it comes back to
  // the app where the sound comes from.
  // Every tab is its own view: a shared tag would let one tab's deactivation
  // cancel the notification another tab just posted.
  private val mediaAction = "${context.packageName}.PKWEB_MEDIA_ACTION.${System.identityHashCode(this)}"
  private val mediaNotificationTag = "pkweb-media-${System.identityHashCode(this)}"
  private val mediaRequestBase = System.identityHashCode(this)
  private var mediaTitle = ""
  private var mediaPlaying = false
  private val seekStepSeconds = 10.0

  private val mediaReceiver = object : BroadcastReceiver() {
    override fun onReceive(receiverContext: Context?, intent: Intent?) {
      when (intent?.getStringExtra("action")) {
        "play" -> {
          mediaStopped = false
          mediaPlaying = true
          media?.play()
          showMediaNotification()
        }
        "pause" -> {
          mediaPlaying = false
          media?.pause()
          showMediaNotification(paused = true)
        }
        "rewind" -> seekMedia(-seekStepSeconds)
        "forward" -> seekMedia(seekStepSeconds)
        // Previous and next belong to the page: it decides what they mean.
        "previous" -> navigateMedia("previoustrack")
        "next" -> navigateMedia("nexttrack")
        "stop" -> {
          mediaPlaying = false
          mediaStopped = true
          media?.stop()
          cancelMediaNotification()
        }
      }
    }
  }

  init {
    ContextCompat.registerReceiver(
      context.applicationContext,
      mediaReceiver,
      IntentFilter(mediaAction),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  private fun showMediaNotification(paused: Boolean = false) {
    try {
      ensureMediaSession()
      val appContext = context.applicationContext
      val manager = appContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(MEDIA_CHANNEL_ID) == null) {
        manager.createNotificationChannel(
          NotificationChannel(MEDIA_CHANNEL_ID, "PK Vidéocaster", NotificationManager.IMPORTANCE_LOW),
        )
      }
      val name = mediaTitle.ifBlank { title.ifBlank { "PK Vidéocaster" } }
      val metadata = MediaMetadataCompat.Builder()
        .putString(MediaMetadataCompat.METADATA_KEY_TITLE, name)
        .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "PKTube")
      if (mediaDurationMs > 0) metadata.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, mediaDurationMs)
      mediaSession?.setMetadata(metadata.build())
      mediaSession?.setPlaybackState(
        PlaybackStateCompat.Builder()
          .setActions(
            PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_STOP or
              PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_SEEK_TO or
              PlaybackStateCompat.ACTION_REWIND or PlaybackStateCompat.ACTION_FAST_FORWARD,
          )
          .setState(
            if (paused) PlaybackStateCompat.STATE_PAUSED else PlaybackStateCompat.STATE_PLAYING,
            // A real position lets the system card draw its seek bar.
            mediaPositionMs,
            1f,
          )
          .build(),
      )
      fun control(action: String, offset: Int): PendingIntent {
        val intent = Intent(mediaAction).setPackage(appContext.packageName).putExtra("action", action)
        return PendingIntent.getBroadcast(
          appContext,
          mediaRequestBase + offset,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
      // Tapping the card brings the app back; the page that plays reports
      // itself on resume, and the app shows that tab.
      val openPending = PendingIntent.getActivity(
        appContext,
        mediaRequestBase,
        appContext.packageManager.getLaunchIntentForPackage(appContext.packageName)
          ?.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      val notification = androidx.core.app.NotificationCompat.Builder(appContext, MEDIA_CHANNEL_ID)
        .setSmallIcon(android.R.drawable.ic_media_play)
        .setContentTitle(name)
        .setContentText(if (paused) "En pause" else "Lecture en cours")
        .setContentIntent(openPending)
        .setOngoing(!paused)
        .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .addAction(android.R.drawable.ic_media_previous, "Précédent", control("previous", 3))
        .addAction(android.R.drawable.ic_media_rew, "Reculer de 10 s", control("rewind", 6))
        .addAction(
          if (paused) android.R.drawable.ic_media_play else android.R.drawable.ic_media_pause,
          if (paused) "Lecture" else "Pause",
          control(if (paused) "play" else "pause", 1),
        )
        .addAction(android.R.drawable.ic_media_ff, "Avancer de 10 s", control("forward", 7))
        .addAction(android.R.drawable.ic_media_next, "Suivant", control("next", 4))
        .addAction(android.R.drawable.ic_delete, "Stop", control("stop", 2))
        .setStyle(
          MediaStyle()
            .setMediaSession(mediaSession?.sessionToken)
            .setShowActionsInCompactView(0, 2, 4),
        )
        .build()
      manager.notify(mediaNotificationTag, MEDIA_NOTIFICATION_ID, notification)
    } catch (e: Exception) {
      Log.w(PKWEB_TAG, "media notification failed: ${e.message}")
    }
  }

  private fun cancelMediaNotification() {
    try {
      val manager = context.applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.cancel(mediaNotificationTag, MEDIA_NOTIFICATION_ID)
    } catch (_: Exception) {
    }
  }

  // The page's own media session: its events drive the notification above, and
  // the notification's actions drive it back through the same object.
  private var media: MediaSession? = null
  private var mediaStopped = false
  // Android's own session, so the notification lands in the system media
  // carousel (with play/pause) rather than among ordinary notifications.
  private var mediaSession: MediaSessionCompat? = null
  private var mediaPlayerId = ""
  private val playerTitles = mutableMapOf<String, String>()
  private var mediaPositionMs = 0L
  private var mediaDurationMs = 0L

  private fun ensureMediaSession() {
    if (mediaSession != null) return
    val session = MediaSessionCompat(context, "PKWebMedia")
    session.setCallback(object : MediaSessionCompat.Callback() {
      override fun onPlay() = toggleMedia(true)
      override fun onPause() = toggleMedia(false)
      override fun onStop() = stopMedia()
      // Android 13+ draws the shade's controls from the session, so the
      // headset keys and the system buttons land here too.
      override fun onSkipToPrevious() = navigateMedia("previoustrack")
      override fun onSkipToNext() = navigateMedia("nexttrack")
      override fun onRewind() = seekMedia(-seekStepSeconds)
      override fun onFastForward() = seekMedia(seekStepSeconds)
    })
    session.isActive = true
    mediaSession = session
  }

  /** Moves the video the notification is about; unknown to a live stream. */
  private fun seekMedia(deltaSeconds: Double) {
    // Only a video the detector attached knows how to jump: a page driven by
    // its own Media Session alone has no id to talk to.
    if (mediaPlayerId.isBlank()) return
    Gecko.controlVideo(session, mediaPlayerId, "seekby", deltaSeconds)
    showMediaNotification(paused = !mediaPlaying)
  }

  /** Hands previous/next to the page: it decides whether they change episode or do nothing. */
  private fun navigateMedia(action: String) {
    if (mediaPlayerId.isNotBlank()) Gecko.controlVideo(session, mediaPlayerId, action, 0.0)
  }

  private fun toggleMedia(play: Boolean) {
    val page = media
    if (page != null) {
      if (play) page.play() else page.pause()
    } else if (mediaPlayerId.isNotBlank()) {
      Gecko.controlVideo(session, mediaPlayerId, if (play) "play" else "pause", 0.0)
    }
    mediaStopped = !play
    mediaPlaying = play
    showMediaNotification(paused = !play)
  }

  private fun stopMedia() {
    val page = media
    if (page != null) {
      page.stop()
    } else if (mediaPlayerId.isNotBlank()) {
      Gecko.controlVideo(session, mediaPlayerId, "pause", 0.0)
    }
    mediaStopped = true
    mediaPlaying = false
    cancelMediaNotification()
    mediaSession?.isActive = false
  }

  /** The detector's view of the page: a site without a Media Session still
   * gets a carousel card, driven by its video events. */
  private fun onDetectorMedia(type: String, id: String, value: String) {
    when (type) {
      "site-player" -> {
        playerTitles[id] = value
        if (id == mediaPlayerId && mediaPlaying) {
          mediaTitle = value
          showMediaNotification()
        }
      }
      // Where the playing video is, so the system card shows a real position.
      "site-state" -> if (id == mediaPlayerId) {
        runCatching { org.json.JSONObject(value) }.getOrNull()?.let { state ->
          mediaPositionMs = (state.optDouble("current", 0.0) * 1000).toLong()
          mediaDurationMs = (state.optDouble("duration", 0.0) * 1000).toLong()
        }
      }
      "site-audible" -> {
        val playing = value.startsWith("1")
        if (playing) {
          mediaPlayerId = id
          mediaTitle = playerTitles[id] ?: title
          mediaPlaying = true
          mediaStopped = false
          showMediaNotification()
        } else if (id == mediaPlayerId) {
          mediaPlaying = false
          showMediaNotification(paused = true)
        }
      }
      "remove-player" -> if (id == mediaPlayerId) {
        mediaPlayerId = ""
        mediaPlaying = false
        cancelMediaNotification()
        mediaSession?.isActive = false
      }
    }
  }

  override fun onPlay(session: GeckoSession, mediaSession: MediaSession) {
    media = mediaSession
    mediaStopped = false
    mediaPlaying = true
    showMediaNotification()
  }

  override fun onPause(session: GeckoSession, mediaSession: MediaSession) {
    mediaPlaying = false
    showMediaNotification(paused = true)
  }

  override fun onStop(session: GeckoSession, mediaSession: MediaSession) {
    mediaPlaying = false
    // The detector is the authority for page videos: Gecko can report a stop
    // or a deactivation while the video is still playing (a site without a
    // Media Session, or a transient one), and that must not cancel the card.
    if (mediaPlayerId.isBlank()) cancelMediaNotification() else showMediaNotification(paused = true)
  }

  override fun onActivated(session: GeckoSession, mediaSession: MediaSession) {
    media = mediaSession
  }

  override fun onDeactivated(session: GeckoSession, mediaSession: MediaSession) {
    media = null
    if (mediaPlayerId.isBlank()) cancelMediaNotification()
  }

  override fun onMetadata(session: GeckoSession, mediaSession: MediaSession, metadata: MediaSession.Metadata) {
    metadata.title?.let {
      mediaTitle = it
      if (mediaPlaying) showMediaNotification()
    }
  }

  override fun onFeatures(session: GeckoSession, mediaSession: MediaSession, features: Long) {
    // Nothing to grant here: features are advisory flags about the page media.
  }

  override fun onPositionState(session: GeckoSession, mediaSession: MediaSession, positionState: MediaSession.PositionState) {
    // The in-app media bar reads progress through the page's own bridge.
  }

  override fun onFullscreen(session: GeckoSession, mediaSession: MediaSession, mediaFullScreen: Boolean, elementMetadata: MediaSession.ElementMetadata?) {
    // The page handles fullscreen itself; the site-fullscreen message reports it.
  }

  private var url = ""
  private var title = ""
  private var loading = false
  private var progress = 0
  private var canGoBack = false
  private var canGoForward = false
  private var fullscreen = false
  private var desktop = false
  private var closed = false
  private var requestCount = 0

  private fun keyboard(): InputMethodManager? = context.getSystemService(InputMethodManager::class.java)

  private fun activity(): Activity? = appContext.activityProvider?.currentActivity

  private val textInput = object : GeckoSession.TextInputDelegate {
    override fun restartInput(session: GeckoSession, reason: Int) {
      post { keyboard()?.restartInput(browser) }
    }

    override fun showSoftInput(session: GeckoSession) {
      post {
        browser.requestFocus()
        keyboard()?.showSoftInput(browser, 0)
      }
    }

    override fun hideSoftInput(session: GeckoSession) {
      post { keyboard()?.hideSoftInputFromWindow(browser.windowToken, 0) }
    }
  }

  private val navigation = object : GeckoSession.NavigationDelegate {
    // Anything the page itself can show is left to the page.
    private val pageSchemes = setOf(
      "http", "https", "about", "data", "blob", "javascript", "file", "chrome", "resource", "moz-extension",
    )

    override fun onLocationChange(
      session: GeckoSession,
      location: String?,
      permissions: List<GeckoSession.PermissionDelegate.ContentPermission>,
      hasUserGesture: Boolean,
    ) {
      post {
        url = location.orEmpty()
        publish()
      }
    }

    override fun onCanGoBack(session: GeckoSession, value: Boolean) {
      post {
        canGoBack = value
        publish()
      }
    }

    // Single-page apps (X, Instagram) change addresses without reloading:
    // NavigationDelegate never sees it, but HistoryDelegate does — and the
    // share button, the address bar and bookmarks read the URL from there.
    override fun onCanGoForward(session: GeckoSession, value: Boolean) {
      post {
        canGoForward = value
        publish()
      }
    }

    override fun onLoadRequest(
      session: GeckoSession,
      request: GeckoSession.NavigationDelegate.LoadRequest,
    ): GeckoResult<AllowOrDeny>? {
      if (Uri.parse(request.uri).scheme?.lowercase() in pageSchemes) return null
      // App and store links belong to the app that handles them.
      post {
        try {
          context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(request.uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          )
        } catch (error: Exception) {
          Log.w(PKWEB_TAG, "no app for ${request.uri}")
        }
      }
      return GeckoResult.deny()
    }

    // Send target="_blank" through the app tab strip, preserving the browser
    // chrome and its sharing, download and extension features. Returning null
    // blocks the child window: the tab strip loads the URL in its own session.
    override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
      if (closed || !uri.startsWith("http://") && !uri.startsWith("https://")) return null
      onOpenLink(mapOf("url" to uri))
      return null
    }
  }

  private val historyDelegate = object : GeckoSession.HistoryDelegate {
    // X and Instagram push a new address without loading a document:
    // NavigationDelegate never sees it, HistoryDelegate does. Without this the
    // address bar and the share button kept the first x.com address.
    override fun onHistoryStateChange(
      session: GeckoSession,
      historyList: GeckoSession.HistoryDelegate.HistoryList,
    ) {
      val item = historyList.getOrNull(historyList.currentIndex) ?: return
      post {
        url = item.uri
        // Single-page apps push history without a navigation: the navigation
        // delegate's canGoBack/canGoForward stay stale unless the history list
        // is read here. This is what makes Back return to a listing instead of
        // the blank start of the tab.
        canGoBack = historyList.currentIndex > 0
        canGoForward = historyList.currentIndex < historyList.size - 1
        publish()
      }
    }
  }

  private val progressDelegate = object : GeckoSession.ProgressDelegate {
    override fun onPageStart(session: GeckoSession, location: String) {
      post {
        loading = true
        publish()
      }
    }

    override fun onPageStop(session: GeckoSession, success: Boolean) {
      post {
        loading = false
        publish()
      }
    }

    override fun onProgressChange(session: GeckoSession, value: Int) {
      post {
        progress = value
        publish()
      }
    }
  }

  private val content = object : GeckoSession.ContentDelegate {
    override fun onTitleChange(session: GeckoSession, value: String?) {
      post {
        title = value.orEmpty()
        publish()
      }
    }

    override fun onFullScreen(session: GeckoSession, value: Boolean) {
      post {
        if (closed || session !== this@PKWebView.session) return@post
        fullscreen = value
        setBackgroundColor(if (value) Color.BLACK else Color.TRANSPARENT)
        publish()
      }
    }

    override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
      post { download(response) }
    }

    // A long press on an image or a link gets PKTube's own menu, so an image
    // can be saved straight to Downloads instead of opening the page's viewer.
    override fun onContextMenu(
      session: GeckoSession,
      screenX: Int,
      screenY: Int,
      element: GeckoSession.ContentDelegate.ContextElement,
    ) {
      post { showContextMenu(element) }
    }

    override fun onCrash(session: GeckoSession) {
      Log.w(PKWEB_TAG, "page crashed, reopening")
      post { replaceSession() }
    }
  }

  private val prompts = object : GeckoSession.PromptDelegate {
    private fun builder(prompt: GeckoSession.PromptDelegate.BasePrompt, message: String?): AlertDialog.Builder? {
      val current = activity() ?: return null
      return AlertDialog.Builder(current).setTitle(prompt.title ?: "").setMessage(message ?: "")
    }

    override fun onAlertPrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.AlertPrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post {
        builder(prompt, prompt.message)
          ?.setPositiveButton(android.R.string.ok) { _, _ -> answer.complete(prompt.dismiss()) }
          ?.setOnCancelListener { answer.complete(prompt.dismiss()) }
          ?.show() ?: answer.complete(prompt.dismiss())
      }
      return answer
    }

    override fun onTextPrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.TextPrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post {
        val dialog = builder(prompt, prompt.message)
        if (dialog == null) {
          answer.complete(prompt.dismiss())
          return@post
        }
        val input = EditText(context).apply { setText(prompt.defaultValue ?: "") }
        dialog.setView(input)
          .setPositiveButton(android.R.string.ok) { _, _ -> answer.complete(prompt.confirm(input.text?.toString() ?: "")) }
          .setNegativeButton(android.R.string.cancel) { _, _ -> answer.complete(prompt.dismiss()) }
          .setOnCancelListener { answer.complete(prompt.dismiss()) }
          .show()
      }
      return answer
    }

    override fun onAuthPrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.AuthPrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post {
        val dialog = builder(prompt, prompt.message)
        if (dialog == null) {
          answer.complete(prompt.dismiss())
          return@post
        }
        val user = EditText(context)
        val password = EditText(context).apply {
          inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val layout = LinearLayout(context).apply {
          orientation = LinearLayout.VERTICAL
          setPadding(48, 8, 48, 0)
          addView(user)
          addView(password)
        }
        dialog.setView(layout)
          .setPositiveButton(android.R.string.ok) { _, _ ->
            answer.complete(prompt.confirm(user.text?.toString() ?: "", password.text?.toString() ?: ""))
          }
          .setNegativeButton(android.R.string.cancel) { _, _ -> answer.complete(prompt.dismiss()) }
          .setOnCancelListener { answer.complete(prompt.dismiss()) }
          .show()
      }
      return answer
    }

    override fun onChoicePrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.ChoicePrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post {
        val dialog = builder(prompt, prompt.message)
        val flat = mutableListOf<GeckoSession.PromptDelegate.ChoicePrompt.Choice>()
        prompt.choices?.forEach { collect(it, flat) }
        if (dialog == null || flat.isEmpty()) {
          answer.complete(prompt.dismiss())
          return@post
        }
        val labels: Array<CharSequence> = flat.map { (it.label ?: "") as CharSequence }.toTypedArray()
        if (prompt.type == GeckoSession.PromptDelegate.ChoicePrompt.Type.MULTIPLE) {
          val checked = BooleanArray(flat.size) { flat[it].selected }
          dialog.setMultiChoiceItems(labels, checked) { _, which, isChecked -> checked[which] = isChecked }
            .setPositiveButton(android.R.string.ok) { _, _ ->
              answer.complete(
                prompt.confirm(flat.filterIndexed { index, _ -> checked[index] }.mapNotNull { it.id }.toTypedArray())
              )
            }
        } else {
          dialog.setSingleChoiceItems(labels, flat.indexOfFirst { it.selected }) { _, which ->
            answer.complete(prompt.confirm(flat[which]))
          }
        }
        dialog.setNegativeButton(android.R.string.cancel) { _, _ -> answer.complete(prompt.dismiss()) }
          .setOnCancelListener { answer.complete(prompt.dismiss()) }
          .show()
      }
      return answer
    }

    // Option groups hold their options in a nested list.
    private fun collect(
      choice: GeckoSession.PromptDelegate.ChoicePrompt.Choice,
      into: MutableList<GeckoSession.PromptDelegate.ChoicePrompt.Choice>,
    ) {
      val children = choice.items
      if (children.isNullOrEmpty()) into += choice else children.filterNotNull().forEach { collect(it, into) }
    }

    override fun onFilePrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.FilePrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post { chooseFiles(prompt, answer) }
      return answer
    }

    private fun chooseFiles(
      prompt: GeckoSession.PromptDelegate.FilePrompt,
      answer: GeckoResult<PromptResponse>,
    ) {
      val current = activity() as? ComponentActivity
      val multiple = prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.MULTIPLE
      if (current == null) {
        answer.complete(prompt.dismiss())
        return
      }
      val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
        type = prompt.mimeTypes?.singleOrNull { it.isNotBlank() } ?: "*/*"
        addCategory(Intent.CATEGORY_OPENABLE)
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
      }
      lateinit var launcher: ActivityResultLauncher<Intent>
      launcher = current.activityResultRegistry.register(
        "pkweb-file-${requestCount++}",
        ActivityResultContracts.StartActivityForResult(),
      ) { result ->
        launcher.unregister()
        val data = result.data
        val chosen = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
          for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let(chosen::add)
        }
        data?.data?.let(chosen::add)
        val picked = if (multiple) chosen.toList() else chosen.take(1)
        answer.complete(
          if (result.resultCode == Activity.RESULT_OK && picked.isNotEmpty()) {
            if (multiple) prompt.confirm(context, picked.toTypedArray()) else prompt.confirm(context, picked.first())
          } else {
            prompt.dismiss()
          },
        )
      }
      try {
        launcher.launch(intent)
      } catch (error: Exception) {
        launcher.unregister()
        answer.complete(prompt.dismiss())
      }
    }

    override fun onBeforeUnloadPrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.BeforeUnloadPrompt,
    ): GeckoResult<PromptResponse> {
      val answer = GeckoResult<PromptResponse>()
      post {
        builder(prompt, prompt.title ?: "")
          ?.setPositiveButton(android.R.string.ok) { _, _ -> answer.complete(prompt.confirm(AllowOrDeny.ALLOW)) }
          ?.setNegativeButton(android.R.string.cancel) { _, _ -> answer.complete(prompt.confirm(AllowOrDeny.DENY)) }
          ?.setOnCancelListener { answer.complete(prompt.confirm(AllowOrDeny.DENY)) }
          ?.show() ?: answer.complete(prompt.confirm(AllowOrDeny.DENY))
      }
      return answer
    }

    // Sign-in flows (Google, Meta) open their form in a pop-up. It is shown as
    // its own window by onNewSession; ad and script pop-ups are blocked by uBlock.
    override fun onPopupPrompt(
      session: GeckoSession,
      prompt: GeckoSession.PromptDelegate.PopupPrompt,
    ): GeckoResult<PromptResponse> = GeckoResult.fromValue(prompt.confirm(AllowOrDeny.ALLOW))
  }

  private val permissions = object : GeckoSession.PermissionDelegate {
    override fun onContentPermissionRequest(
      session: GeckoSession,
      permission: GeckoSession.PermissionDelegate.ContentPermission,
    ): GeckoResult<Int> {
      val answer = GeckoResult<Int>()
      val allow = GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW
      val deny = GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY
      val needed: List<String>? = when (permission.permission) {
        GeckoSession.PermissionDelegate.PERMISSION_GEOLOCATION ->
          listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        GeckoSession.PermissionDelegate.PERMISSION_DESKTOP_NOTIFICATION ->
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()
        GeckoSession.PermissionDelegate.PERMISSION_PERSISTENT_STORAGE,
        GeckoSession.PermissionDelegate.PERMISSION_STORAGE_ACCESS,
        GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE,
        GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE,
        GeckoSession.PermissionDelegate.PERMISSION_MEDIA_KEY_SYSTEM_ACCESS,
        -> emptyList()
        else -> {
          answer.complete(deny)
          null
        }
      }
      if (needed == null) return answer
      // The site may already have been answered through the engine's own settings.
      if (permission.value != GeckoSession.PermissionDelegate.ContentPermission.VALUE_PROMPT || needed.isEmpty()) {
        answer.complete(if (permission.value == deny) deny else allow)
      } else {
        post {
          ask(needed) { granted -> answer.complete(if (granted) allow else deny) }
        }
      }
      return answer
    }

    override fun onMediaPermissionRequest(
      session: GeckoSession,
      uri: String,
      video: Array<GeckoSession.PermissionDelegate.MediaSource>?,
      audio: Array<GeckoSession.PermissionDelegate.MediaSource>?,
      callback: GeckoSession.PermissionDelegate.MediaCallback,
    ) {
      post {
        val needed = buildList {
          if (!video.isNullOrEmpty()) add(Manifest.permission.CAMERA)
          if (!audio.isNullOrEmpty()) add(Manifest.permission.RECORD_AUDIO)
        }
        ask(needed) { granted ->
          post { if (granted) callback.grant(video?.firstOrNull(), audio?.firstOrNull()) else callback.reject() }
        }
      }
    }

    override fun onAndroidPermissionsRequest(
      session: GeckoSession,
      requested: Array<out String>?,
      callback: GeckoSession.PermissionDelegate.Callback,
    ) {
      post {
        ask(requested?.filterNotNull().orEmpty()) { granted ->
          post { if (granted) callback.grant() else callback.reject() }
        }
      }
    }
  }

  /** Asks Android for the permissions a page needs and reports whether all were granted. */
  private fun ask(permissions: List<String>, onResult: (Boolean) -> Unit) {
    val current = activity() as? ComponentActivity
    val missing = permissions.filter {
      ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
    }
    if (current == null || missing.isEmpty()) {
      onResult(missing.isEmpty())
      return
    }
    lateinit var launcher: ActivityResultLauncher<Array<String>>
    launcher = current.activityResultRegistry.register(
      "pkweb-permission-${requestCount++}",
      ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
      launcher.unregister()
      onResult(missing.all { result[it] == true })
    }
    try {
      launcher.launch(missing.toTypedArray())
    } catch (error: Exception) {
      launcher.unregister()
      onResult(false)
    }
  }

  private var session = openSession()

  private fun settings() = GeckoSessionSettings.Builder()
    .userAgentMode(
      if (desktop) GeckoSessionSettings.USER_AGENT_MODE_DESKTOP else GeckoSessionSettings.USER_AGENT_MODE_MOBILE
    )
    .viewportMode(
      if (desktop) GeckoSessionSettings.VIEWPORT_MODE_DESKTOP else GeckoSessionSettings.VIEWPORT_MODE_MOBILE
    )
    .build()

  private fun openSession(): GeckoSession = GeckoSession(settings()).also(::attach)

  /** Gives a session the page's delegates, opens it and wires its messages. */
  private fun attach(created: GeckoSession) {
    created.textInput.setDelegate(textInput)
    created.navigationDelegate = navigation
    created.historyDelegate = historyDelegate
    created.progressDelegate = progressDelegate
    created.contentDelegate = content
    created.promptDelegate = prompts
    created.permissionDelegate = permissions
    created.setMediaSessionDelegate(this)
    if (!created.isOpen) created.open(runtime)
    Gecko.registerVideoSession(created) { type, detectedUrl, detectedTitle ->
      post {
        if (closed || created !== session) return@post
        onDetectorMedia(type, detectedUrl, detectedTitle)
        // The page script reports each address once per document; the tab list removes repeats.
        onMessage(
          when (type) {
            "scroll" -> mapOf("type" to "scroll", "direction" to detectedUrl)
            "site-audible" -> mapOf(
              "type" to type,
              "url" to detectedUrl,
              "playing" to detectedTitle.startsWith("1"),
              "muted" to (detectedTitle.length > 1 && detectedTitle[1] == '1'),
            )
            // A site player port: the url field carries its id, not an address.
            "site-player", "remove-player", "site-fullscreen", "site-fullscreen-exit" ->
              mapOf("type" to type, "url" to detectedUrl, "title" to detectedTitle)
            "site-state" -> mapOf("type" to type, "url" to detectedUrl, "state" to detectedTitle)
            else -> {
              val meta = runCatching { org.json.JSONObject(detectedTitle) }.getOrNull()
              mapOf(
                "type" to "video",
                "url" to detectedUrl,
                "title" to meta?.optString("title").orEmpty().ifBlank { "Video" },
                "referer" to meta?.optString("referer").orEmpty(),
                "cookies" to meta?.optString("cookies").orEmpty(),
                "userAgent" to meta?.optString("userAgent").orEmpty(),
              )
            }
          }
        )
      }
    }
  }



  // The toolbar follows the finger: a drag up (the page scrolls down) hides it
  // and a drag down brings it back. The engine still gets every event.
  private var touchY = 0f
  private var scrollAt = 0L
  private var scrollDirection = ""

  private fun followsTouch(event: MotionEvent) {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> touchY = event.y
      MotionEvent.ACTION_MOVE -> {
        val delta = event.y - touchY
        if (abs(delta) < 36f) return
        val direction = if (delta < 0) "down" else "up"
        val now = SystemClock.uptimeMillis()
        if (direction == scrollDirection || now - scrollAt < 160) return
        scrollDirection = direction
        scrollAt = now
        touchY = event.y
        onMessage(mapOf("type" to "scroll", "direction" to direction))
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        scrollDirection = ""
        scrollAt = 0
      }
    }
  }

  init {
    addView(browser, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    browser.setSession(session)
    session.textInput.setView(browser)
  }

  suspend fun thumbnail(): String {
    val bitmap = withContext(Dispatchers.Main) { browser.capturePixels().await() }
    return withContext(Dispatchers.Default) {
      try {
        val width = minOf(bitmap.width, 640)
        val height = maxOf(1, (bitmap.height.toLong() * width / bitmap.width).toInt())
        val small = Bitmap.createScaledBitmap(bitmap, width, height, true)
        try {
          val bytes = ByteArrayOutputStream()
          small.compress(Bitmap.CompressFormat.JPEG, 82, bytes)
          "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
        } finally {
          if (small !== bitmap) small.recycle()
        }
      } finally {
        bitmap.recycle()
      }
    }
  }

  fun controlVideo(id: String, action: String, value: Double) =
    Gecko.controlVideo(session, id, action, value)

  /** The page that just started playing asks every other tab to pause. */
  fun pauseOtherVideos() = Gecko.pauseOtherSessions(session)

  private fun publish() {
    if (closed) return
    onNavigate(
      mapOf(
        "url" to url,
        "title" to title,
        "loading" to loading,
        "progress" to progress,
        "canGoBack" to canGoBack,
        "canGoForward" to canGoForward,
        "fullscreen" to fullscreen,
        "desktop" to desktop,
      )
    )
  }

  fun loadUrl(value: String) {
    if (closed) return
    // A fresh tab starts on about:blank. Leaving it in the history makes the
    // first Back land on a blank screen instead of the previous site page.
    if ((url.isBlank() || url == "about:blank") && value.startsWith("http")) {
      session.purgeHistory()
    }
    url = value
    loading = true
    publish()
    session.loadUri(value)
  }

  fun goBack() {
    if (!closed && canGoBack) session.goBack()
  }

  fun goForward() {
    if (!closed && canGoForward) session.goForward()
  }

  fun reload() {
    if (!closed) session.reload()
  }

  fun stop() {
    if (!closed) session.stop()
  }

  fun exitFullscreen() {
    if (closed) return
    session.exitFullScreen()
    fullscreen = false
    publish()
  }

  fun setDesktopMode(value: Boolean) {
    if (closed) return
    desktop = value
    session.settings.userAgentMode =
      if (desktop) GeckoSessionSettings.USER_AGENT_MODE_DESKTOP else GeckoSessionSettings.USER_AGENT_MODE_MOBILE
    session.settings.viewportMode =
      if (desktop) GeckoSessionSettings.VIEWPORT_MODE_DESKTOP else GeckoSessionSettings.VIEWPORT_MODE_MOBILE
    publish()
    session.reload()
  }

  fun close() {
    if (closed) return
    closed = true
    try {
      context.applicationContext.unregisterReceiver(mediaReceiver)
    } catch (_: Exception) {
    }
    cancelMediaNotification()
    mediaSession?.release()
    mediaSession = null
    Gecko.unregisterVideoSession(session)
    browser.releaseSession()
    session.close()
  }

  private fun replaceSession() {
    if (closed) return
    Gecko.unregisterVideoSession(session)
    browser.releaseSession()
    session.close()
    session = openSession()
    browser.setSession(session)
    session.textInput.setView(browser)
    if (url.isNotBlank()) session.loadUri(url)
  }

  private fun download(response: WebResponse) {
    try {
      val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val request = DownloadManager.Request(Uri.parse(response.uri))
      // The file is often tied to the session that asked for it.
      response.headers?.forEach { (name, value) ->
        if (name.equals("Cookie", true) || name.equals("User-Agent", true) || name.equals("Referer", true)) {
          request.addRequestHeader(name, value)
        }
      }
      val extension = MimeTypeMap.getFileExtensionFromUrl(Uri.parse(response.uri).lastPathSegment.orEmpty())
      request.setMimeType(
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase()) ?: "application/octet-stream"
      )
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      val name = fileName(response)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
      } else {
        request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, name)
      }
      manager.enqueue(request)
      onMessage(mapOf("type" to "download", "name" to name))
    } catch (error: Exception) {
      Log.w(PKWEB_TAG, "download failed", error)
    }
  }

  private fun showContextMenu(element: GeckoSession.ContentDelegate.ContextElement) {
    val current = activity() ?: return
    if (closed) return
    val french = Locale.getDefault().language == "fr"
    val image = element.srcUri?.takeIf { it.startsWith("http") }
    val link = element.linkUri?.takeIf { it.startsWith("http") }
    val imageType = image?.let {
      MimeTypeMap.getSingleton().getMimeTypeFromExtension(
        MimeTypeMap.getFileExtensionFromUrl(it).lowercase(),
      )
    }
    val isImage = element.type == GeckoSession.ContentDelegate.ContextElement.TYPE_IMAGE ||
      (imageType?.startsWith("image/") == true)
    val actions = mutableListOf<Pair<String, () -> Unit>>()
    if (isImage && image != null) {
      actions += (if (french) "Télécharger l’image" else "Download image") to { downloadUrl(image, true) }
      actions += (if (french) "Copier l’adresse de l’image" else "Copy image address") to {
        copyText(image, if (french) "Adresse de l’image copiée" else "Image address copied")
      }
    }
    if (link != null) {
      actions += (if (french) "Ouvrir le lien" else "Open link") to { session.loadUri(link) }
      actions += (if (french) "Copier le lien" else "Copy link") to {
        copyText(link, if (french) "Lien copié" else "Link copied")
      }
      if (STREAM_URL.containsMatchIn(link)) {
        actions += (if (french) "Télécharger le lien" else "Download link") to { downloadUrl(link, false) }
      }
    }
    if (actions.isEmpty()) return
    val builder = AlertDialog.Builder(current)
    val title = (element.title ?: element.altText)?.trim()?.take(120)
    if (!title.isNullOrBlank()) builder.setTitle(title)
    builder
      .setItems(actions.map { it.first }.toTypedArray()) { _, which -> actions[which].second() }
      .setNegativeButton(if (french) "Annuler" else "Cancel", null)
      .show()
  }

  /** A long-pressed image or media link, saved through the system downloader. */
  private fun downloadUrl(url: String, image: Boolean) {
    try {
      val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val uri = Uri.parse(url)
      val request = DownloadManager.Request(uri)
      if (this.url.startsWith("http")) request.addRequestHeader("Referer", this.url)
      val segment = uri.lastPathSegment.orEmpty()
      val extension = MimeTypeMap.getFileExtensionFromUrl(segment).lowercase()
      val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
        ?: if (image) "image/jpeg" else "application/octet-stream"
      request.setMimeType(mime)
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      val name = downloadName(segment, extension, image)
      request.setTitle(name)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
      } else {
        request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, name)
      }
      manager.enqueue(request)
      onMessage(mapOf("type" to "download", "name" to name))
    } catch (error: Exception) {
      Log.w(PKWEB_TAG, "download failed", error)
    }
  }

  private fun downloadName(segment: String, extension: String, image: Boolean): String {
    val base = segment.substringAfterLast('/').substringAfterLast('\\').substringBefore('?').take(90)
      .ifBlank { (if (image) "pktube-image-" else "pktube-file-") + System.currentTimeMillis() }
    if (extension.isNotBlank()) return base
    return if (image) "$base.jpg" else base
  }

  private fun copyText(value: String, message: String) {
    try {
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("PKTube", value))
      Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
    } catch (error: Exception) {
      Log.w(PKWEB_TAG, "clipboard failed", error)
    }
  }

  private fun fileName(response: WebResponse): String {
    val disposition = response.headers?.entries?.firstOrNull { it.key.equals("Content-Disposition", true) }?.value
    val quoted = disposition?.let { Regex("filename\\*?=\"?([^\";]+)\"?").find(it)?.groupValues?.get(1) }
    val candidate = (quoted ?: Uri.parse(response.uri).lastPathSegment ?: "download")
      .substringAfterLast('/').substringAfterLast('\\')
    return candidate.ifBlank { "download" }.take(120)
  }
}
