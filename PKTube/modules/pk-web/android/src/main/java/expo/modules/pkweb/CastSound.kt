package expo.modules.pkweb

import org.json.JSONObject

/** Receiver, player and YouTube report different gain controls. Never write to a fixed device output. */
internal class CastSound {
  enum class Route { STREAM, DEVICE, RENDERING, LOUNGE }
  private val rejected = mutableSetOf<Pair<Route, Boolean>>()
  private var silenced: Route? = null
  private var restore = 0.0

  fun reject(route: Route, mute: Boolean) {
    rejected.add(route to mute)
  }

  fun route(mute: Boolean, cast: CastReceiver?, media: JSONObject?, screen: DlnaClient?, yt: LoungeChannel.State?): Route? =
    choose(mute, cast?.lastStatus, media, if (mute) screen?.muted != null else screen?.volumeLevel != null, yt)

  internal fun choose(mute: Boolean, status: JSONObject?, media: JSONObject?, rendering: Boolean,
                      yt: LoungeChannel.State?): Route? {
    val bit = if (mute) CastReceiver.COMMAND_STREAM_MUTE else CastReceiver.COMMAND_STREAM_VOLUME
    val entry = media?.optJSONArray("status")?.optJSONObject(0)
    val stream = entry?.optJSONObject("volume")
    val reported = if (mute) stream?.has("muted") == true else stream != null && stream.optDouble("level") in 0.0..1.0
    val available = reported && stream?.optString("controlType")?.equals("fixed", true) != true && (Route.STREAM to mute) !in rejected
    val advertised = available && CastReceiver.supports(media, bit)
    // Some YouTube media sessions publish a writable gain without the command bits.
    if (yt != null && available && (advertised || (entry?.optInt("mediaSessionId", -1) ?: -1) >= 0)) return Route.STREAM
    if (CastReceiver.volumeOf(status) != null && (Route.DEVICE to mute) !in rejected) return Route.DEVICE
    if (advertised) return Route.STREAM
    if (rendering && (Route.RENDERING to mute) !in rejected) return Route.RENDERING
    if (yt?.volume != null && (!mute || yt.muted != null) && (Route.LOUNGE to mute) !in rejected) return Route.LOUNGE
    return null
  }

  // Some players implement only gain. Never unmute them to an invented (possibly full) volume.
  fun silencedByGain(route: Route?, level: Double?) = route != null && silenced == route && level == 0.0

  fun toggleGain(route: Route, current: Double, mute: Boolean, send: (Double) -> Boolean): Boolean {
    if (mute) {
      if (current <= 0.0 || !send(0.0)) return false
      restore = current
      silenced = route
    } else {
      if (!silencedByGain(route, current) || !send(restore)) return false
      silenced = null
    }
    return true
  }

  fun clearGainMute() { silenced = null }
}
