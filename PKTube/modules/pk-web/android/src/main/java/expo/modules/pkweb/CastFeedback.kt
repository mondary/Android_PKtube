package expo.modules.pkweb

import kotlin.math.abs

/** A successful Lounge POST only queues a command. It isn't a playback sample. */
internal class CastFeedback {
  class Rate(val value: Double, val at: Long)
  var pendingRate: Rate? = null
    private set
  var rateUnconfirmed = false
    private set
  private var seekTarget: Long? = null
  private var seekAt = 0L
  private var lastRateRequest: Rate? = null

  fun requestRate(value: Double, now: Long): Rate {
    val command = Rate(value, now)
    lastRateRequest = command
    pendingRate = command
    rateUnconfirmed = false
    return command
  }

  fun observeRate(rate: Double?, at: Long, now: Long) {
    val last = lastRateRequest ?: return
    if (at >= last.at && rate != null && abs(rate - last.value) < 0.001) {
      pendingRate = null
      lastRateRequest = null
      rateUnconfirmed = false
    } else if (now - last.at >= 3200) {
      pendingRate = null
      rateUnconfirmed = true
    }
  }

  fun seek(targetMs: Long, now: Long) {
    seekTarget = targetMs
    seekAt = now
  }

  // Keep the thumb at the requested destination until a fresh TV sample
  // arrives, including across old status packets already in flight.
  fun pendingSeek(actual: Long, sampledAt: Long, now: Long): Long? {
    val target = seekTarget ?: return null
    if (now - seekAt >= 4000 || (sampledAt >= seekAt && abs(actual - target) <= 2500)) seekTarget = null
    return seekTarget
  }

  companion object {
    fun useLoungePosition(yt: LoungeChannel.State?, castAt: Long, hasCastTime: Boolean): Boolean =
      yt?.position != null && (!hasCastTime || yt.positionAt >= castAt)
  }
}
