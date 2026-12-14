package expo.modules.pkweb

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.mediarouter.app.MediaRouteChooserDialog
import androidx.mediarouter.media.MediaRouteSelector
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.LaunchOptions
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadOptions
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import java.util.concurrent.Executors

/**
 * Cast options: starts on the Default Media Receiver for PK Vidéocaster streams
 * and enables Android TV receivers so switching to YouTube (`233637DE`) also
 * launches the native YouTube app on Android TV / Google TV boxes.
 */
class PKCastOptionsProvider : OptionsProvider {
  override fun getCastOptions(context: Context): CastOptions =
    CastOptions.Builder()
      .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
      .setLaunchOptions(
        LaunchOptions.Builder()
          .setAndroidReceiverCompatible(true)
          .build(),
      )
      .build()

  override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

/**
 * Chromecast support, full flavour only. The stream URL is handed to the
 * receiver, so a source that needs the page's cookies or referer will not play
 * there: the browser player stays the fallback.
 *
 * Two receivers share this one context:
 * - PK Vidéocaster streams go to the Default Media Receiver (`CC1AD845`);
 * - YouTube videos, Shorts and lives go to YouTube's own receiver
 *   (`233637DE`): the receiver is asked for its screen id on the MDX channel,
 *   then the video is started and driven through YouTube's Lounge protocol, the
 *   same way the official YouTube app casts. No other app is involved.
 */
object PKCast {
  const val supported = true

  private const val TAG = "PKCast"
  private const val DEFAULT_APP_ID = CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID
  private const val YOUTUBE_APP_ID = "233637DE"
  // Android TV and Google TV report the native YouTube app under this id, with 233637DE as universal id.
  private const val YOUTUBE_TV_APP_ID = "2C6A6E3D"
  private const val YOUTUBE_MDX_NAMESPACE = "urn:x-cast:com.google.youtube.mdx"
  private const val MDX_STATUS_REQUEST = """{"type":"getMdxSessionStatus"}"""
  private val MDX_RETRY_DELAYS_MS = longArrayOf(1_500L, 3_500L, 7_000L)

  private data class PendingStream(
    val url: String,
    val mime: String,
    val title: String,
    /** Kept when another stream of the same film replaces the current one. */
    val positionMs: Long,
    val rate: Double,
  )

  private data class PendingYouTube(
    val videoId: String,
    val title: String,
    val positionSec: Double,
    val listId: String,
  )

  // The receiver the context discovers and launches for; the framework only
  // knows one at a time, so each cast makes sure it is the right one.
  private var targetAppId: String = DEFAULT_APP_ID
  private var pendingStream: PendingStream? = null
  private var pendingYouTube: PendingYouTube? = null
  private var listener: SessionManagerListener<CastSession>? = null
  // The session the MDX channel is attached to; cleared only when that session ends.
  @Volatile private var youTubeSession: CastSession? = null

  private val mainHandler = Handler(Looper.getMainLooper())
  private val mdxRetries = mutableListOf<Runnable>()
  private val loungeExecutor = Executors.newSingleThreadExecutor()
  private val lounge = YouTubeLounge()

  @Volatile private var youTubeScreenId: String? = null
  @Volatile private var youTubeVideoId: String = ""
  @Volatile private var youTubeTitle: String = ""
  @Volatile private var youTubeDispatched: Boolean = false
  @Volatile private var youTubePlaying: Boolean = false
  @Volatile private var youTubeError: String = ""

  private fun session(activity: Activity) = try {
    if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) != ConnectionResult.SUCCESS) null
    else CastContext.getSharedInstance(activity).sessionManager.currentCastSession
      ?.takeIf { it.isConnected }
  } catch (_: Exception) { null }

  private fun isYouTubeSession(session: CastSession): Boolean {
    if (session === youTubeSession) return true
    val appId = runCatching { session.applicationMetadata?.applicationId }.getOrNull()
    return appId == YOUTUBE_APP_ID || appId == YOUTUBE_TV_APP_ID
  }

  private fun switchReceiver(context: CastContext, appId: String) {
    if (targetAppId != appId) {
      targetAppId = appId
      context.setReceiverApplicationId(appId)
    }
  }

  private fun cancelMdxRetries() {
    mdxRetries.forEach { mainHandler.removeCallbacks(it) }
    mdxRetries.clear()
  }

  private fun clearYouTubeState() {
    cancelMdxRetries()
    youTubeScreenId = null
    youTubeVideoId = ""
    youTubeTitle = ""
    youTubeDispatched = false
    youTubePlaying = false
    youTubeError = ""
    lounge.reset()
  }

  fun status(activity: Activity): Map<String, Any> {
    val session = session(activity) ?: return mapOf("connected" to false)
    val youtube = isYouTubeSession(session)
    // A YouTube Cast session can resume across app restarts before castYouTube
    // is called: re-attach the MDX listener so screenId and controls work.
    if (youtube && session !== youTubeSession) {
      runCatching {
        val context = CastContext.getSharedInstance(activity)
        ensureListener(context)
        attachYouTube(session)
      }
    }
    val client = session.remoteMediaClient
    val status = client?.mediaStatus
    val hasMedia = status?.mediaInfo != null
    val volume = runCatching { session.volume }.getOrElse { status?.streamVolume ?: 1.0 }
    val muted = runCatching { session.isMute }.getOrElse { status?.isMute ?: false }
    val loaded = hasMedia || (youtube && youTubeDispatched)
    val playing = if (hasMedia) status?.playerState == MediaStatus.PLAYER_STATE_PLAYING else youtube && youTubePlaying
    val mediaTitle = status?.mediaInfo?.metadata?.getString(MediaMetadata.KEY_TITLE).orEmpty()
    val duration = if (hasMedia) (client?.streamDuration ?: 0L).coerceAtLeast(0) else 0L
    val seekable = if (youtube) (hasMedia && duration > 0L) else status?.isMediaCommandSupported(MediaStatus.COMMAND_SEEK) == true
    return mapOf(
      "connected" to true,
      "mode" to (if (youtube) "youtube" else "media"),
      "loaded" to loaded,
      "device" to (session.castDevice?.friendlyName ?: ""),
      "title" to mediaTitle.ifBlank { if (youtube) youTubeTitle else "" },
      "url" to (status?.mediaInfo?.contentId ?: ""),
      "videoId" to (if (youtube) youTubeVideoId else ""),
      "error" to (if (youtube) youTubeError else ""),
      "playing" to playing,
      "position" to (if (hasMedia) client?.approximateStreamPosition ?: 0L else 0L),
      "duration" to duration,
      "seekable" to seekable,
      "rateSupported" to (if (youtube) false else status?.isMediaCommandSupported(MediaStatus.COMMAND_PLAYBACK_RATE) == true),
      "rate" to (status?.playbackRate ?: 1.0),
      "volume" to volume,
      "muted" to muted,
      "volumeSupported" to true,
      "muteSupported" to true,
    )
  }

  fun control(activity: Activity, action: String, value: Double): Boolean {
    if (action == "disconnect") {
      return try {
        pendingStream = null
        pendingYouTube = null
        clearYouTubeState()
        CastContext.getSharedInstance(activity).sessionManager.endCurrentSession(true)
        true
      } catch (_: Exception) {
        false
      }
    }
    val session = session(activity) ?: return false
    // Volume and mute belong to the receiver itself: they work for both
    // receivers, even before any media is loaded.
    when (action) {
      "volume" -> {
        val level = value.coerceIn(0.0, 1.0)
        return try {
          session.setVolume(level)
          true
        } catch (_: Exception) {
          false
        }
      }
      "mute" -> {
        val muted = value > 0.5
        return try {
          session.setMute(muted)
          true
        } catch (_: Exception) {
          false
        }
      }
    }
    if (isYouTubeSession(session)) {
      // Lounge is the path the official remote uses; fall back to RemoteMediaClient
      // if control is pressed before the MDX screen id has arrived on a resumed session.
      val screenId = youTubeScreenId
      if (screenId != null) {
        when (action) {
          "play" -> {
            youTubePlaying = true
            loungeExecutor.execute { runCatching { lounge.sendCommand(screenId, "play") } }
          }
          "pause" -> {
            youTubePlaying = false
            loungeExecutor.execute { runCatching { lounge.sendCommand(screenId, "pause") } }
          }
          "seek" -> {
            val seconds = (value / 1000.0).coerceAtLeast(0.0).toInt().toString()
            loungeExecutor.execute { runCatching { lounge.sendCommand(screenId, "seekTo", mapOf("newTime" to seconds)) } }
          }
          "stop" -> {
            youTubePlaying = false
            loungeExecutor.execute { runCatching { lounge.sendCommand(screenId, "stopVideo") } }
          }
          else -> return false
        }
        return true
      }
    }
    val client = session.remoteMediaClient ?: return false
    val status = client.mediaStatus ?: return false
    when (action) {
      "play" -> client.play()
      "pause" -> client.pause()
      "seek" -> {
        if (!status.isMediaCommandSupported(MediaStatus.COMMAND_SEEK)) return false
        client.seek(value.toLong().coerceIn(0, client.streamDuration.coerceAtLeast(0)))
      }
      "rate" -> {
        if (!status.isMediaCommandSupported(MediaStatus.COMMAND_PLAYBACK_RATE) || value !in 0.5..2.0) return false
        client.setPlaybackRate(value)
      }
      "stop" -> client.stop()
      else -> return false
    }
    return true
  }

  fun cast(activity: Activity, url: String, title: String, positionMs: Double, rate: Double): Map<String, Any> {
    val mime = mimeType(url) ?: return mapOf("started" to false, "reason" to "unsupported")
    // Without Play Services, CastContext would block the main thread for
    // several seconds before failing: answer straight away instead.
    if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) != ConnectionResult.SUCCESS) {
      return mapOf("started" to false, "reason" to "unavailable")
    }
    val context = try {
      CastContext.getSharedInstance(activity)
    } catch (_: Exception) {
      return mapOf("started" to false, "reason" to "unavailable")
    }
    pendingYouTube = null
    val job = PendingStream(url, mime, title, positionMs.toLong().coerceAtLeast(0), rate.takeIf { it > 0 } ?: 1.0)
    val session = context.sessionManager.currentCastSession
    if (session != null && session.isConnected && !isYouTubeSession(session)) {
      loadStream(session, job)
      return mapOf("started" to true, "reason" to "connected")
    }
    // The YouTube receiver cannot play a URL: switching the receiver ends that session first.
    switchReceiver(context, DEFAULT_APP_ID)
    clearYouTubeState()
    pendingStream = job
    ensureListener(context)
    // The chooser lists the Cast devices; the session listener loads the media
    // as soon as the receiver connects.
    val dialog = MediaRouteChooserDialog(activity)
    dialog.routeSelector = context.mergedSelector ?: MediaRouteSelector.Builder()
      .addControlCategory(CastMediaControlIntent.categoryForCast(DEFAULT_APP_ID))
      .build()
    dialog.setOnCancelListener { pendingStream = null }
    dialog.show()
    return mapOf("started" to true, "reason" to "chooser")
  }

  /**
   * Sends a YouTube video to YouTube's receiver. A session that already runs
   * that receiver takes the video at once; otherwise the device picker opens
   * and the video follows once the receiver is up.
   */
  fun castYouTube(
    activity: Activity,
    videoId: String,
    title: String,
    positionSec: Double,
    listId: String,
  ): Map<String, Any> {
    val cleanId = videoId.trim()
    if (!YouTubeLounge.isValidVideoId(cleanId)) {
      return mapOf("started" to false, "reason" to "unsupported")
    }
    if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) != ConnectionResult.SUCCESS) {
      return mapOf("started" to false, "reason" to "unavailable")
    }
    val context = try {
      CastContext.getSharedInstance(activity)
    } catch (_: Exception) {
      return mapOf("started" to false, "reason" to "unavailable")
    }
    pendingStream = null
    val job = PendingYouTube(cleanId, title.trim(), positionSec.coerceAtLeast(0.0), listId.trim())
    val session = context.sessionManager.currentCastSession
    if (session != null && session.isConnected && isYouTubeSession(session)) {
      pendingYouTube = job
      youTubeTitle = job.title
      youTubeError = ""
      ensureListener(context)
      attachYouTube(session)
      return mapOf("started" to true, "reason" to "connected")
    }
    // The default receiver cannot play a YouTube video: switching ends that session first.
    switchReceiver(context, YOUTUBE_APP_ID)
    clearYouTubeState()
    pendingYouTube = job
    youTubeTitle = job.title
    ensureListener(context)
    val dialog = MediaRouteChooserDialog(activity)
    dialog.routeSelector = context.mergedSelector ?: MediaRouteSelector.Builder()
      .addControlCategory(CastMediaControlIntent.categoryForCast(YOUTUBE_APP_ID))
      .build()
    dialog.setOnCancelListener { pendingYouTube = null }
    dialog.show()
    return mapOf("started" to true, "reason" to "chooser")
  }

  private fun ensureListener(context: CastContext) {
    if (listener != null) return
    val created = object : SessionManagerListener<CastSession> {
      override fun onSessionStarting(session: CastSession) = Unit
      override fun onSessionStarted(session: CastSession, sessionId: String) = onConnected(session)
      override fun onSessionStartFailed(session: CastSession, error: Int) {
        pendingStream = null
        pendingYouTube = null
      }
      override fun onSessionEnding(session: CastSession) = Unit
      override fun onSessionEnded(session: CastSession, error: Int) {
        if (session === youTubeSession) {
          // The video keeps playing on the TV unless the session was stopped;
          // what ends here is our control over it.
          youTubeSession = null
          clearYouTubeState()
          if (targetAppId == YOUTUBE_APP_ID) switchReceiver(context, DEFAULT_APP_ID)
        } else if (targetAppId == DEFAULT_APP_ID) {
          pendingStream = null
        }
      }
      override fun onSessionResuming(session: CastSession, sessionId: String) = Unit
      override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) = onConnected(session)
      override fun onSessionResumeFailed(session: CastSession, error: Int) {
        pendingStream = null
        pendingYouTube = null
      }
      override fun onSessionSuspended(session: CastSession, reason: Int) = Unit
    }
    listener = created
    context.sessionManager.addSessionManagerListener(created, CastSession::class.java)
  }

  private fun onConnected(session: CastSession) {
    if (isYouTubeSession(session) || pendingYouTube != null) {
      attachYouTube(session)
      return
    }
    val job = pendingStream ?: return
    pendingStream = null
    loadStream(session, job)
  }

  private fun attachYouTube(session: CastSession) {
    youTubeSession = session
    try {
      session.setMessageReceivedCallbacks(YOUTUBE_MDX_NAMESPACE) { _, _, message -> onMdxMessage(message) }
    } catch (error: Exception) {
      Log.w(TAG, "YouTube MDX namespace unavailable", error)
    }
    if (youTubeScreenId != null) {
      dispatchYouTube()
      return
    }
    cancelMdxRetries()
    requestScreenId(session)
    // A receiver that was just launched answers the screen id a beat after the
    // session starts, so the question is asked again until it comes.
    for (delay in MDX_RETRY_DELAYS_MS) {
      val retry = Runnable {
        if (youTubeScreenId == null && session.isConnected) requestScreenId(session)
      }
      mdxRetries.add(retry)
      mainHandler.postDelayed(retry, delay)
    }
  }

  private fun requestScreenId(session: CastSession) {
    runCatching { session.sendMessage(YOUTUBE_MDX_NAMESPACE, MDX_STATUS_REQUEST) }
      .onFailure { Log.w(TAG, "YouTube MDX request failed", it) }
  }

  private fun onMdxMessage(message: String) {
    val screenId = YouTubeLounge.parseScreenId(message) ?: return
    youTubeScreenId = screenId
    cancelMdxRetries()
    dispatchYouTube()
  }

  private fun dispatchYouTube() {
    val job = pendingYouTube ?: return
    val screenId = youTubeScreenId ?: return
    pendingYouTube = null
    youTubeVideoId = job.videoId
    youTubeTitle = job.title
    youTubeDispatched = false
    youTubeError = ""
    loungeExecutor.execute {
      val ok = runCatching { lounge.playVideo(screenId, job.videoId, job.positionSec, job.listId) }
        .onFailure { Log.w(TAG, "YouTube Lounge play failed", it) }
        .getOrDefault(false)
      if (ok) {
        youTubeDispatched = true
        youTubePlaying = true
      } else {
        youTubeError = "lounge"
      }
    }
  }

  private fun loadStream(session: CastSession, job: PendingStream) {
    val client = session.remoteMediaClient ?: return
    val metadata = MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE).apply {
      putString(MediaMetadata.KEY_TITLE, job.title)
    }
    val media = MediaInfo.Builder(job.url)
      .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
      .setContentType(job.mime)
      .setMetadata(metadata)
      .build()
    client.load(media, MediaLoadOptions.Builder()
      .setAutoplay(true)
      .setPlayPosition(job.positionMs)
      .setPlaybackRate(job.rate.coerceIn(0.5, 2.0))
      .build())
  }

  private fun mimeType(url: String): String? {
    val path = url.substringBefore('#').substringBefore('?').lowercase()
    return when {
      path.endsWith(".m3u8") -> "application/x-mpegURL"
      path.endsWith(".mpd") -> "application/dash+xml"
      path.endsWith(".mp4") || path.endsWith(".m4v") -> "video/mp4"
      path.endsWith(".webm") -> "video/webm"
      path.endsWith(".mkv") -> "video/x-matroska"
      path.endsWith(".mp3") -> "audio/mpeg"
      path.endsWith(".m4a") || path.endsWith(".aac") -> "audio/mp4"
      else -> null
    }
  }
}
