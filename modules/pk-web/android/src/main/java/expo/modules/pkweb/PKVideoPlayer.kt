package expo.modules.pkweb

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.media.AudioManager
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Toast
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import java.util.Locale
import kotlin.math.abs

internal object PKVideoPlayer {
  fun show(activity: Activity, url: String, referer: String) {
    require(url.startsWith("https://") || url.startsWith("http://"))
    val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    val headers = if (referer.startsWith("https://") || referer.startsWith("http://")) {
      mapOf("Referer" to referer)
    } else emptyMap()
    val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setDefaultRequestProperties(headers)
    val player = ExoPlayer.Builder(activity).setMediaSourceFactory(DefaultMediaSourceFactory(activity).setDataSourceFactory(http)).build()
    val view = PlayerView(activity).apply { this.player = player; setBackgroundColor(Color.BLACK) }
    val root = FrameLayout(activity).apply { addView(view) }
    val controls = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }
    var locked = false
    val lock = Button(activity).apply { text = "🔓" }
    val speed = Button(activity).apply { text = "1×" }
    val close = Button(activity).apply { text = "✕" }
    lock.setOnClickListener {
      locked = !locked
      lock.text = if (locked) "🔒" else "🔓"
      view.useController = !locked
      speed.visibility = if (locked) View.GONE else View.VISIBLE
      close.visibility = if (locked) View.GONE else View.VISIBLE
    }
    speed.setOnClickListener {
      val rates = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
      val index = rates.indexOfFirst { it > player.playbackParameters.speed + 0.01f }
      val rate = rates[if (index < 0) 0 else index]
      player.setPlaybackSpeed(rate)
      speed.text = String.format(Locale.ROOT, "%s×", rate)
    }
    close.setOnClickListener { dialog.dismiss() }
    controls.addView(speed)
    controls.addView(lock)
    controls.addView(close)
    root.addView(controls, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
    var startY = 0f
    var startX = 0f
    var brightness = 0f
    var moved = false
    val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    var volume = 0
    view.setOnTouchListener { _, event ->
      if (locked) return@setOnTouchListener true
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startX = event.x
          startY = event.y
          brightness = dialog.window?.attributes?.screenBrightness?.takeIf { it >= 0 } ?: 0.5f
          volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val delta = (startY - event.y) / view.height.coerceAtLeast(1)
          if (abs(delta) > 0.03f) {
            moved = true
            if (startX < view.width / 2f) {
              dialog.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = (brightness + delta).coerceIn(0.01f, 1f)
                window.attributes = params
              }
            } else {
              val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
              audio.setStreamVolume(AudioManager.STREAM_MUSIC, (volume + delta * max).toInt().coerceIn(0, max), 0)
            }
            true
          } else true
        }
        MotionEvent.ACTION_UP -> {
          if (!moved) view.performClick()
          true
        }
        else -> true
      }
    }
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        Toast.makeText(activity, error.message ?: "Playback error", Toast.LENGTH_LONG).show()
      }
    })
    dialog.setContentView(root)
    dialog.setOnDismissListener { view.player = null; player.release() }
    dialog.show()
    dialog.window?.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
    player.setMediaItem(MediaItem.fromUri(url))
    player.prepare()
    player.play()
  }
}
