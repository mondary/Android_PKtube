package expo.modules.pkweb

import org.json.JSONObject

/** Never fall through from a fixed Chromecast to the same output through Lounge. */
internal class CastSound {
  enum class Route { STREAM, DEVICE, RENDERING, LOUNGE }
  private val rejected = mutableSetOf<Pair<Route, Boolean>>()

  fun reject(route: Route, mute: Boolean) {
    rejected.add(route to mute)
  }

  fun route(mute: Boolean, cast: CastReceiver?, media: JSONObject?, screen: DlnaClient?, yt: LoungeChannel.State?): Route? =
    choose(mute, cast != null, cast?.lastStatus, media, if (mute) screen?.muted != null else screen?.volumeLevel != null, yt)

  internal fun choose(mute: Boolean, cast: Boolean, status: JSONObject?, media: JSONObject?, rendering: Boolean,
                      yt: LoungeChannel.State?): Route? {
    val bit = if (mute) CastReceiver.COMMAND_STREAM_MUTE else CastReceiver.COMMAND_STREAM_VOLUME
    val stream = media?.optJSONArray("status")?.optJSONObject(0)?.optJSONObject("volume")
    val streamReady = stream?.has(if (mute) "muted" else "level") == true && CastReceiver.supports(media, bit) &&
      (Route.STREAM to mute) !in rejected
    // The YouTube player can have adjustable gain even when HDMI output is fixed.
    if (yt != null && streamReady) return Route.STREAM
    if (CastReceiver.volumeOf(status) != null && (Route.DEVICE to mute) !in rejected) return Route.DEVICE
    if (streamReady) return Route.STREAM
    if (rendering && (Route.RENDERING to mute) !in rejected) return Route.RENDERING
    if (!cast && yt?.volume != null && (!mute || yt.muted != null) && (Route.LOUNGE to mute) !in rejected) return Route.LOUNGE
    return null
  }
}
