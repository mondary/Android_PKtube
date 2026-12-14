package expo.modules.pkweb

import android.app.Activity

/** Chromecast needs Google Play Services, which the FOSS build does not ship. */
object PKCast {
  const val supported = false

  fun cast(activity: Activity, url: String, title: String, positionMs: Double, rate: Double): Map<String, Any> =
    mapOf("started" to false, "reason" to "unavailable")

  fun castYouTube(
    activity: Activity,
    videoId: String,
    title: String,
    positionSec: Double,
    listId: String,
  ): Map<String, Any> = mapOf("started" to false, "reason" to "unavailable")

  fun status(activity: Activity): Map<String, Any> = mapOf("connected" to false)
  fun control(activity: Activity, action: String, value: Double): Boolean = false
}
