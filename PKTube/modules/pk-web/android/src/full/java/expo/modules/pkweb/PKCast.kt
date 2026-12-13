package expo.modules.pkweb

import android.app.Activity
import android.content.Context
import androidx.mediarouter.app.MediaRouteChooserDialog
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadOptions
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.Session
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability

/** Cast options for the default media receiver: no receiver of our own to host. */
class PKCastOptionsProvider : OptionsProvider {
  override fun getCastOptions(context: Context): CastOptions =
    CastOptions.Builder()
      .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
      .build()

  override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

/**
 * Chromecast support, full flavour only. The stream URL is handed to the
 * receiver, so a source that needs the page's cookies or referer will not play
 * there: the browser player stays the fallback.
 */
object PKCast {
  const val supported = true

  private data class Pending(
    val url: String,
    val mime: String,
    val title: String,
    /** Kept when another stream of the same film replaces the current one. */
    val positionMs: Long,
    val rate: Double,
  )

  private var pending: Pending? = null
  private var listener: SessionManagerListener<CastSession>? = null

  private fun session(activity: Activity) = try {
    if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) != ConnectionResult.SUCCESS) null
    else CastContext.getSharedInstance(activity).sessionManager.currentCastSession
      ?.takeIf { it.isConnected }
  } catch (_: Exception) { null }

  fun status(activity: Activity): Map<String, Any> {
    val session = session(activity) ?: return mapOf("connected" to false)
    val client = session.remoteMediaClient
      ?: return mapOf("connected" to true, "loaded" to false, "device" to (session.castDevice?.friendlyName ?: ""))
    val status = client.mediaStatus
    val volume = runCatching { session.volume }.getOrElse { status?.streamVolume ?: 1.0 }
    val muted = runCatching { session.isMute }.getOrElse { status?.isMute ?: false }
    return mapOf(
      "connected" to true,
      "loaded" to (status?.mediaInfo != null),
      "device" to (session.castDevice?.friendlyName ?: ""),
      "title" to (status?.mediaInfo?.metadata?.getString(MediaMetadata.KEY_TITLE) ?: ""),
      "url" to (status?.mediaInfo?.contentId ?: ""),
      "playing" to (status?.playerState == MediaStatus.PLAYER_STATE_PLAYING),
      "position" to client.approximateStreamPosition,
      "duration" to client.streamDuration.coerceAtLeast(0),
      "seekable" to (status?.isMediaCommandSupported(MediaStatus.COMMAND_SEEK) == true),
      "rateSupported" to (status?.isMediaCommandSupported(MediaStatus.COMMAND_PLAYBACK_RATE) == true),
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
        CastContext.getSharedInstance(activity).sessionManager.endCurrentSession(true)
        true
      } catch (_: Exception) {
        false
      }
    }
    val session = session(activity) ?: return false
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
      "volume" -> {
        val level = value.coerceIn(0.0, 1.0)
        try {
          if (status.isMediaCommandSupported(MediaStatus.COMMAND_SET_VOLUME)) client.setStreamVolume(level)
          else session.setVolume(level)
        } catch (_: Exception) {
          return false
        }
      }
      "mute" -> {
        val muted = value > 0.5
        try {
          if (status.isMediaCommandSupported(MediaStatus.COMMAND_TOGGLE_MUTE)) client.setStreamMute(muted)
          else session.setMute(muted)
        } catch (_: Exception) {
          return false
        }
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
    } catch (error: Exception) {
      return mapOf("started" to false, "reason" to "unavailable")
    }
    val job = Pending(url, mime, title, positionMs.toLong().coerceAtLeast(0), rate.takeIf { it > 0 } ?: 1.0)
    val session = context.sessionManager.currentCastSession
    if (session != null && session.isConnected) {
      load(session, job)
      return mapOf("started" to true, "reason" to "connected")
    }
    pending = job
    ensureListener(context)
    // The chooser lists the Cast devices; the session listener loads the media
    // as soon as the receiver connects.
    val dialog = MediaRouteChooserDialog(activity)
    dialog.routeSelector = context.mergedSelector
      ?: return mapOf("started" to false, "reason" to "unavailable")
    dialog.show()
    return mapOf("started" to true, "reason" to "chooser")
  }

  private fun ensureListener(context: CastContext) {
    if (listener != null) return
    val created = object : SessionManagerListener<CastSession> {
      override fun onSessionStarting(session: CastSession) = Unit
      override fun onSessionStarted(session: CastSession, sessionId: String) = resume(session)
      override fun onSessionStartFailed(session: CastSession, error: Int) { pending = null }
      override fun onSessionEnding(session: CastSession) = Unit
      override fun onSessionEnded(session: CastSession, error: Int) { pending = null }
      override fun onSessionResuming(session: CastSession, sessionId: String) = Unit
      override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) = resume(session)
      override fun onSessionResumeFailed(session: CastSession, error: Int) { pending = null }
      override fun onSessionSuspended(session: CastSession, reason: Int) = Unit
    }
    listener = created
    context.sessionManager.addSessionManagerListener(created, CastSession::class.java)
  }

  private fun resume(session: CastSession) {
    val job = pending ?: return
    pending = null
    load(session, job)
  }

  private fun load(session: CastSession, job: Pending) {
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
