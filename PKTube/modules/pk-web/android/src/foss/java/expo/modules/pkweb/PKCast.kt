package expo.modules.pkweb

import android.app.Activity

/** Chromecast needs Google Play Services, which the FOSS build does not ship. */
object PKCast {
  const val supported = false

  fun cast(activity: Activity, url: String, title: String): Map<String, Any> =
    mapOf("started" to false, "reason" to "unavailable")
}
