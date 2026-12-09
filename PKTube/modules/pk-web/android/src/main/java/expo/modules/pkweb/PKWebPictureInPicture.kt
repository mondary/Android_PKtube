package expo.modules.pkweb

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.core.content.ContextCompat

/** PiP for Gecko tabs. MainActivity calls this before the YouTube PiP handler. */
object PKWebPictureInPicture {
  private var owner: PKWebView? = null
  private var playerId = ""
  private var playing = false
  private var active = false
  // Keep the owner until onResume/onStop resolves whether PiP was expanded or
  // dismissed: Android may send onModeChanged(false) before onStop.
  private var sessionOwner: PKWebView? = null
  private var sessionPlayerId = ""
  private var registered = false
  private var decor: View? = null
  private val hidden = mutableSetOf<View>()
  private val bounds = mutableListOf<Pair<View, Rect>>()
  private val preDraw = ViewTreeObserver.OnPreDrawListener {
    fill()
    true
  }
  private const val ACTION = "expo.modules.pkweb.PIP_CONTROL"
  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      val view = owner ?: return
      when (intent.getStringExtra("command")) {
        "toggle" -> {
          val action = if (playing) "pause" else "play"
          view.controlVideo(playerId, action, 0.0)
          playing = !playing
          view.pipActivity()?.let { updateParams(it) }
        }
        "close" -> {
          view.pausePipMedia(playerId)
          playing = false
          view.pipActivity()?.finishAndRemoveTask()
        }
      }
    }
  }

  fun onPlayback(view: PKWebView, id: String, isPlaying: Boolean) {
    if (owner !== view || playerId != id) return
    playing = isPlaying
    view.pipActivity()?.let { updateParams(it) }
  }

  fun setCandidate(view: PKWebView, id: String, isPlaying: Boolean, enabled: Boolean) {
    if (active) {
      if (view === owner && id == playerId) {
        playing = isPlaying
        view.pipActivity()?.let { updateParams(it) }
      }
      return
    }
    if (!enabled || id.isBlank()) {
      if (owner === view) {
        owner = null
        playerId = ""
      }
      return
    }
    owner = view
    playerId = id
    playing = isPlaying
    // Disarm a previously armed YouTube auto-entry: Gecko must own this entry.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      view.pipActivity()?.let { activity ->
        runCatching { activity.setPictureInPictureParams(params(activity)) }
      }
    }
  }

  private fun params(activity: Activity): PictureInPictureParams {
    fun action(command: String, title: String, icon: Int, code: Int): RemoteAction {
      val intent = Intent(ACTION).setPackage(activity.packageName).putExtra("command", command)
      val pending = PendingIntent.getBroadcast(activity, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      return RemoteAction(Icon.createWithResource(activity, icon), title, title, pending)
    }
    val french = java.util.Locale.getDefault().language == "fr"
    val close = action("close", if (french) "Fermer" else "Close", android.R.drawable.ic_menu_close_clear_cancel, 2)
    val builder = PictureInPictureParams.Builder()
      .setAspectRatio(Rational(16, 9))
      .setActions(listOf(
        action("toggle", if (playing) (if (french) "Pause" else "Pause") else (if (french) "Lecture" else "Play"),
          if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play, 1),
        close,
      ))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) builder.setCloseAction(close)
    return builder.build()
  }

  private fun updateParams(activity: Activity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.isInPictureInPictureMode) {
      runCatching { activity.setPictureInPictureParams(params(activity)) }
    }
  }

  fun onUserLeaveHint(activity: Activity): Boolean {
    val view = owner ?: return false
    if (!playing || playerId.isBlank() || !view.isShown || Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
      !activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return false
    if (!registered) {
      ContextCompat.registerReceiver(activity.applicationContext, receiver, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
      registered = true
    }
    view.controlVideo(playerId, "pip-enter", 0.0)
    return try {
      active = true
      sessionOwner = view
      sessionPlayerId = playerId
      val entered = activity.enterPictureInPictureMode(params(activity))
      if (!entered) {
        active = false
        sessionOwner = null
        sessionPlayerId = ""
        view.controlVideo(playerId, "pip-exit", 0.0)
      }
      entered
    } catch (_: Exception) {
      active = false
      sessionOwner = null
      sessionPlayerId = ""
      view.controlVideo(playerId, "pip-exit", 0.0)
      false
    }
  }

  /** A stopped PiP activity was dismissed; expanding it resumes instead. */
  fun onActivityStopped(activity: Activity) {
    if (activity.isChangingConfigurations) return
    val view = sessionOwner ?: return
    view.pausePipMedia(sessionPlayerId)
    playing = false
    sessionOwner = null
    sessionPlayerId = ""
  }

  fun onActivityResumed() {
    if (!active) {
      sessionOwner = null
      sessionPlayerId = ""
    }
  }

  fun onModeChanged(activity: Activity, inPip: Boolean): Boolean {
    if (!active) return false
    if (inPip) {
      val view = owner ?: return false
      val root = activity.window.decorView
      decor = root
      bounds.clear()
      var child: View = view
      while (child !== root) {
        bounds.add(child to Rect(child.left, child.top, child.right, child.bottom))
        val parent = child.parent as? ViewGroup ?: break
        for (i in 0 until parent.childCount) {
          val sibling = parent.getChildAt(i)
          if (sibling !== child && sibling.visibility == View.VISIBLE) {
            sibling.visibility = View.INVISIBLE
            hidden.add(sibling)
          }
        }
        child = parent
      }
      root.viewTreeObserver.addOnPreDrawListener(preDraw)
      fill()
    } else {
      owner?.controlVideo(playerId, "pip-exit", 0.0)
      decor?.viewTreeObserver?.takeIf { it.isAlive }?.removeOnPreDrawListener(preDraw)
      hidden.forEach { it.visibility = View.VISIBLE }
      hidden.clear()
      for ((view, rect) in bounds.asReversed()) {
        view.measure(View.MeasureSpec.makeMeasureSpec(rect.width(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(rect.height(), View.MeasureSpec.EXACTLY))
        view.layout(rect.left, rect.top, rect.right, rect.bottom)
      }
      bounds.clear()
      decor = null
      active = false
    }
    return true
  }

  private fun fill() {
    val root = decor ?: return
    if (root.width <= 0 || root.height <= 0) return
    for ((view, _) in bounds.asReversed()) {
      view.measure(View.MeasureSpec.makeMeasureSpec(root.width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(root.height, View.MeasureSpec.EXACTLY))
      view.layout(0, 0, root.width, root.height)
    }
  }
}
