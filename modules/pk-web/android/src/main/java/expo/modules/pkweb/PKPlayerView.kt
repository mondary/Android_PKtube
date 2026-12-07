package expo.modules.pkweb

import android.content.Context
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import androidx.media3.ui.PlayerView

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

  private var swallow = false
  private val detector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(e: MotionEvent): Boolean = true

    override fun onDoubleTap(e: MotionEvent): Boolean {
      onDoubleTap?.invoke(e.x)
      swallow = true
      return true
    }
  })

  override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
    swallow = false
    detector.onTouchEvent(ev)
    // Only the second press is kept from the controls: single taps still reach
    // them and show or hide the bar as before.
    if (swallow) return true
    return super.dispatchTouchEvent(ev)
  }
}
