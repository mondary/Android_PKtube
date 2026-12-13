package com.mondary.pktubetv

import android.content.Intent
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.tv.CastReceiverContext
import com.google.android.gms.cast.tv.media.MediaLoadCommandCallback
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks

/** Bridges Cast Connect's media session to the native TV player. */
class CastPlayback(private val activity: MainActivity, private val showPlayer: (PlayerView) -> Unit) {
  private val player = ExoPlayer.Builder(activity).build()
  private val session = MediaSessionCompat(activity, "PKTubeTV")
  private val receiver = CastReceiverContext.getInstance()
  private var title = ""

  init {
    session.setCallback(object : MediaSessionCompat.Callback() {
      override fun onPlay() = player.play()
      override fun onPause() = player.pause()
      override fun onSeekTo(pos: Long) = player.seekTo(pos)
      override fun onStop() = player.stop()
    })
    session.isActive = true
    receiver.mediaManager.setSessionCompatToken(session.sessionToken)
    receiver.mediaManager.setMediaLoadCommandCallback(object : MediaLoadCommandCallback() {
      override fun onLoad(senderId: String?, request: MediaLoadRequestData): Task<MediaLoadRequestData> {
        val info = request.mediaInfo
          ?: return Tasks.forException(IllegalArgumentException("Media information missing"))
        val url = info.contentUrl ?: info.contentId
        if (url.isNullOrBlank() || !(url.startsWith("https://") || url.startsWith("http://"))) {
          return Tasks.forException(IllegalArgumentException("Unsupported media URL"))
        }
        title = info.metadata?.getString(com.google.android.gms.cast.MediaMetadata.KEY_TITLE).orEmpty()
        val view = PlayerView(activity).apply {
          this.player = this@CastPlayback.player
          useController = true
        }
        showPlayer(view)
        player.setMediaItem(MediaItem.fromUri(url))
        if (request.currentTime > 0) player.seekTo(request.currentTime)
        player.prepare()
        player.playWhenReady = request.autoplay != false
        updateStatus()
        return Tasks.forResult(request)
      }
    })
    player.addListener(object : Player.Listener {
      override fun onEvents(player: Player, events: Player.Events) = updateStatus()
    })
  }

  private fun updateStatus() {
    val state = when {
      player.playbackState == Player.STATE_BUFFERING -> PlaybackStateCompat.STATE_BUFFERING
      player.isPlaying -> PlaybackStateCompat.STATE_PLAYING
      player.playbackState == Player.STATE_ENDED -> PlaybackStateCompat.STATE_STOPPED
      else -> PlaybackStateCompat.STATE_PAUSED
    }
    session.setMetadata(MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
      .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, player.duration.coerceAtLeast(0))
      .build())
    session.setPlaybackState(PlaybackStateCompat.Builder()
      .setActions(PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
        PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_SEEK_TO or PlaybackStateCompat.ACTION_STOP)
      .setState(state, player.currentPosition, player.playbackParameters.speed, SystemClock.elapsedRealtime())
      .build())
  }

  fun handle(intent: Intent): Boolean = receiver.mediaManager.onNewIntent(intent)

  fun stop() = player.stop()

  fun release() {
    receiver.mediaManager.setSessionCompatToken(null)
    session.release()
    player.release()
  }
}
