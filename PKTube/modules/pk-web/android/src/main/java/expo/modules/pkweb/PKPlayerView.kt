package expo.modules.pkweb

import android.content.Context
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ViewConfiguration
import androidx.media3.ui.PlayerView
import kotlin.math.hypot

internal const val PLAYER_SWIPE_START_DP = 7f

/**
 * A player view that sees a double tap before its own controls do. With the
 * controller visible, the controls would otherwise swallow the gesture and the
 * second tap would only toggle them again.
 */
class PKPlayerView @JvmOverloads constructor(
  context: Context,
  attrs: AttributeSet? = null,
  defStyleAttr: Int = 0,
) : PlayerView(context, attrs, defStyleAttr) {
  var onDoubleTap: ((Float) -> Unit)? = null
  var onLongPressStart: (() -> Boolean)? = null
  var onLongPressEnd: (() -> Unit)? = null

  private var swallow = false
  private var longPressConsumed = false
  private val swipeStart = PLAYER_SWIPE_START_DP * resources.displayMetrics.density
  private var holdMoved = false
  private var downX = 0f
  private var downY = 0f
  private val holdDelay = ViewConfiguration.getLongPressTimeout().toLong().coerceAtLeast(800L)
  private val startHold = Runnable {
    if (isAttachedToWindow) longPressConsumed = onLongPressStart?.invoke() == true
  }
  private val detector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(e: MotionEvent): Boolean = true

    override fun onDoubleTap(e: MotionEvent): Boolean {
      onDoubleTap?.invoke(e.x)
      swallow = true
      return true
    }
  }).apply { setIsLongpressEnabled(false) }

  override fun onDetachedFromWindow() {
    removeCallbacks(startHold)
    super.onDetachedFromWindow()
  }

  override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
    swallow = false
    if (ev.actionMasked == MotionEvent.ACTION_DOWN) {
      longPressConsumed = false
      holdMoved = false
      downX = ev.x
      downY = ev.y
      removeCallbacks(startHold)
    } else if (ev.actionMasked == MotionEvent.ACTION_POINTER_DOWN ||
      (ev.actionMasked == MotionEvent.ACTION_MOVE && !holdMoved &&
        hypot((ev.x - downX).toDouble(), (ev.y - downY).toDouble()) >= swipeStart)
    ) {
      holdMoved = true
      removeCallbacks(startHold)
    } else if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) {
      removeCallbacks(startHold)
    }
    detector.onTouchEvent(ev)
    if (ev.actionMasked == MotionEvent.ACTION_DOWN && !swallow) postDelayed(startHold, holdDelay)
    if (longPressConsumed) {
      // A swipe or pinch takes over before the finger lifts.
      if (holdMoved) {
        onLongPressEnd?.invoke()
        longPressConsumed = false
      } else if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) {
        onLongPressEnd?.invoke()
        longPressConsumed = false
        return true
      } else {
        return true
      }
    }
    // Only the second press is kept from the controls: single taps still reach
    // them and show or hide the bar as before.
    if (swallow) return true
    return super.dispatchTouchEvent(ev)
  }
}
