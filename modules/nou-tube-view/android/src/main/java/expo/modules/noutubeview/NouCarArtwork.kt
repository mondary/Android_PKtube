package expo.modules.noutubeview

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.TimeUnit
import okhttp3.Cache
import okhttp3.OkHttpClient
import okhttp3.Request

internal fun Context.carArtworkUri(artwork: String, fallbackId: String? = null): Uri? {
  val image = Uri.parse(artwork)
  val id = image.pathSegments.getOrNull(1)?.takeIf {
    image.host == "i.ytimg.com" && CAR_VIDEO_ID.matches(it)
  } ?: fallbackId ?: return null
  return Uri.Builder().scheme("content")
    .authority("$packageName.carartwork")
    .appendPath(id)
    .build()
}

/** Android Auto reads artwork over a local content URI, not an HTTPS icon URI. */
class NouCarArtwork : ContentProvider() {
  private val client by lazy {
    OkHttpClient.Builder()
      .cache(Cache(File(requireNotNull(context).cacheDir, "car-thumbnails"), 12L * 1024 * 1024))
      .followRedirects(false)
      .callTimeout(5, TimeUnit.SECONDS)
      .build()
  }

  override fun onCreate() = true
  override fun getType(uri: Uri) = "image/jpeg"

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val id = uri.pathSegments.singleOrNull()
    if (mode != "r" || id == null || !CAR_VIDEO_ID.matches(id)) throw FileNotFoundException()
    return openPipeHelper(uri, "image/jpeg", null, id) { descriptor, _, _, _, videoId ->
      ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
        // The provider exposes only public YouTube thumbnail IDs: no arbitrary
        // hosts, redirects, cookies, account paths or authentication headers.
        val request = Request.Builder().url("https://i.ytimg.com/vi/$videoId/mqdefault.jpg").build()
        try {
          client.newCall(request).execute().use { response ->
            val body = response.body
            if (response.isSuccessful && body != null) {
              val source = body.source()
              if (!source.request(512_001L)) source.inputStream().copyTo(output)
            }
          }
        } catch (_: java.io.IOException) {
          // A failed thumbnail must not interrupt the car's media browser.
        }
      }
    }
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
    selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
}
