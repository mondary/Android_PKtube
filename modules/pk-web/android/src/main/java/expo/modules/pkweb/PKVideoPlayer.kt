package expo.modules.pkweb

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.media.AudioManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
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
import kotlin.math.roundToInt

/** Full-screen player for the streams the browser detects; the page that hosted them is the referer. */
internal object PKVideoPlayer {
  fun show(activity: Activity, url: String, referer: String) {
    require(url.startsWith("https://") || url.startsWith("http://"))
    val french = Locale.getDefault().language == "fr"
    val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    val headers = if (referer.startsWith("https://") || referer.startsWith("http://")) {
      mapOf("Referer" to referer)
    } else emptyMap()
    val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setDefaultRequestProperties(headers)
    val player = ExoPlayer.Builder(activity).setMediaSourceFactory(DefaultMediaSourceFactory(activity).setDataSourceFactory(http)).build()
    val view = PlayerView(activity).apply { this.player = player; setBackgroundColor(Color.BLACK) }
    val root = FrameLayout(activity).apply { addView(view) }

    // Readout for the brightness and volume gestures.
    val gesture = TextView(activity).apply {
      setTextColor(Color.WHITE)
      setBackgroundColor(0xAA000000.toInt())
      setPadding(24, 12, 24, 12)
      textSize = 16f
      visibility = View.GONE
    }
    val hideGesture = Runnable { gesture.visibility = View.GONE }
    fun showGesture(label: String, percent: Int) {
      gesture.text = "$label $percent %"
      gesture.visibility = View.VISIBLE
      gesture.removeCallbacks(hideGesture)
      gesture.postDelayed(hideGesture, 1_200)
    }
    root.addView(
      gesture,
      FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER),
    )

    fun action(label: String) = Button(activity).apply {
      text = label
      background = null
      setTextColor(Color.WHITE)
      textSize = 18f
      setPadding(16, 8, 16, 8)
    }
    val controls = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }
    var locked = false
    val lock = action("🔓")
    val speed = action("1×")
    val close = action("✕")
    lock.setOnClickListener {
      locked = !locked
      lock.text = if (locked) "🔒" else "🔓"
      view.useController = !locked
      // The hidden buttons keep their space so the lock stays under the same finger.
      speed.visibility = if (locked) View.INVISIBLE else View.VISIBLE
      close.visibility = if (locked) View.INVISIBLE else View.VISIBLE
    }
    speed.setOnClickListener {
      val rates = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
      val index = rates.indexOfFirst { it > player.playbackParameters.speed + 0.01f }
      val rate = rates[if (index < 0) 0 else index]
      player.setPlaybackSpeed(rate)
      speed.text = if (rate == rate.toInt().toFloat()) "${rate.toInt()}×" else "$rate×"
    }
    close.setOnClickListener { dialog.dismiss() }
    controls.addView(speed)
    controls.addView(lock)
    controls.addView(close)
    root.addView(controls, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))

    // Left half: brightness. Right half: volume. A tap shows or hides the playback controls.
    val brightnessLabel = if (french) "Luminosité" else "Brightness"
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
          // Until this player sets its own value, the window follows the system brightness.
          brightness = dialog.window?.attributes?.screenBrightness?.takeIf { it >= 0 }
            ?: Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f
          volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val delta = (startY - event.y) / view.height.coerceAtLeast(1)
          if (abs(delta) > 0.03f) {
            moved = true
            if (startX < view.width / 2f) {
              val value = (brightness + delta).coerceIn(0.01f, 1f)
              dialog.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = value
                window.attributes = params
              }
              showGesture(brightnessLabel, (value * 100).roundToInt())
            } else {
              val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
              val value = (volume + delta * max).roundToInt().coerceIn(0, max)
              audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0)
              showGesture("Volume", if (max == 0) 0 else 100 * value / max)
            }
          }
          true
        }
        MotionEvent.ACTION_UP -> {
          // This listener owns the surface; the player view's own click toggles its controls.
          if (!moved) view.performClick()
          true
        }
        else -> true
      }
    }
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        Log.w(PKWEB_TAG, "stream playback failed: ${error.errorCodeName}")
        val reason = when {
          // Android refuses cleartext traffic for this app: such a stream can never start.
          url.startsWith("http://") ->
            if (french) "PKTube ne lit pas les flux servis en HTTP simple"
            else "PKTube cannot play streams served over plain HTTP"
          french -> "Ce flux ne démarre pas seul. Essayez le lecteur du site."
          else -> "This stream cannot play separately. Try the site player."
        }
        Toast.makeText(activity, reason, Toast.LENGTH_LONG).show()
        dialog.dismiss()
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
