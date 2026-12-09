package expo.modules.noutubeview

import android.content.Context
import android.content.SharedPreferences

/**
 * Last library snapshot sent by the JavaScript side, kept in preferences so
 * Android Auto can show something before the app has been opened since boot.
 */
object NouMediaLibrary {
  private const val PREFS = "pktube_media_library"
  private const val KEY = "items"
  private const val ROOT_ID = "root"

  @Volatile var json: String = "[]"
  @Volatile var revision: Int = 0
  var listener: (() -> Unit)? = null

  fun init(context: Context) {
    val prefs: SharedPreferences = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    json = prefs.getString(KEY, null) ?: "[]"
  }

  fun update(context: Context, value: String) {
    json = value
    revision++
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit().putString(KEY, value).apply()
    listener?.invoke()
  }
}
