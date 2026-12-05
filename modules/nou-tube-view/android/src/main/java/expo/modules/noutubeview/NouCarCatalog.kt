package expo.modules.noutubeview

import android.content.Context
import android.net.Uri
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import kotlin.coroutines.resume

internal const val CAR_YOUTUBE = "https://m.youtube.com"
internal val CAR_VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")
internal val CAR_PLAYLIST_ID = Regex("[A-Za-z0-9_-]{2,100}")

internal fun youtubeVideoId(uri: Uri): String? {
  if (uri.scheme != "https" || uri.host !in setOf(
      "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be",
    )) return null
  val id = when {
    uri.host == "youtu.be" -> uri.pathSegments.firstOrNull()
    uri.path == "/watch" -> uri.getQueryParameter("v")
    uri.pathSegments.firstOrNull() in setOf("shorts", "live", "embed") -> uri.pathSegments.getOrNull(1)
    else -> null
  }
  return id?.takeIf(CAR_VIDEO_ID::matches)
}

internal data class NouCarItem(
  val id: String,
  val title: String,
  val subtitle: String = "",
  val artwork: String = "",
)

/** Unattached browser using PKTube's WebView profile. Cookies stay in WebView. */
internal fun Context.createCarWebView(autoplay: Boolean): NouWebView = NouWebView(this).apply {
  settings.mediaPlaybackRequiresUserGesture = !autoplay
  val ua = settings.userAgentString.replace("; wv", "").replace(" Version/4.0", "")
  setUserAgent(ua)
  CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
  // Give the unattached WebView a mobile viewport for the page's layout and player.
  val width = (360 * resources.displayMetrics.density).toInt()
  val height = (640 * resources.displayMetrics.density).toInt()
  measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
    View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
  layout(0, 0, width, height)
  keepPageVisible()
}

internal class NouCarCatalog(private val context: Context) {
  private val reads = Mutex()
  private val extract by lazy {
    context.resources.openRawResource(R.raw.nou_car_catalog).bufferedReader().use { it.readText().trim() }
  }

  suspend fun playlists(): List<NouCarItem>? = read("$CAR_YOUTUBE/feed/playlists", "playlist")

  suspend fun history(): List<NouCarItem>? = read("$CAR_YOUTUBE/feed/history", "video")

  suspend fun playlist(id: String): List<NouCarItem>? {
    if (!CAR_PLAYLIST_ID.matches(id)) return emptyList()
    return read("$CAR_YOUTUBE/playlist?list=${Uri.encode(id)}", "video")
  }

  suspend fun search(query: String): List<NouCarItem>? {
    if (query.isBlank()) return emptyList()
    return read("$CAR_YOUTUBE/results?search_query=${Uri.encode(query.trim().take(250))}", "video")
  }

  private suspend fun read(url: String, kind: String): List<NouCarItem>? = withTimeoutOrNull(13_000L) {
    reads.withLock {
      val browser = context.createCarWebView(autoplay = false)
      try {
        suspendCancellableCoroutine { page ->
          browser.webViewClient = object : WebViewClient() {
            override fun onPageCommitVisible(view: WebView, url: String) = readData(view, url, false)

            override fun onPageFinished(view: WebView, url: String) = readData(view, url, true)

            private fun readData(view: WebView, finished: String, finishedLoading: Boolean) {
              if (!page.isActive || view.url != finished) return
              val uri = Uri.parse(finished)
              if (uri.scheme != "https" || uri.host !in setOf("m.youtube.com", "www.youtube.com")) {
                if (finishedLoading) page.resume(emptyList<NouCarItem>())
                return
              }
              view.evaluateJavascript("window.ytInitialData ? ($extract)('$kind') : null") { result ->
                if (!page.isActive || view.url != finished) return@evaluateJavascript
                val items = decode(result, if (kind == "playlist") CAR_PLAYLIST_ID else CAR_VIDEO_ID)
                if (finishedLoading || !items.isNullOrEmpty()) page.resume(items ?: emptyList())
              }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
              if (request.isForMainFrame && page.isActive) page.resume(null)
            }
          }
          browser.loadUrl(url)
        }
      } finally {
        browser.stopLoading()
        browser.destroy()
      }
    }
  }

  private fun decode(result: String?, idPattern: Regex): List<NouCarItem>? {
    val array = runCatching { JSONArray(result) }.getOrNull() ?: return null
    return (0 until array.length()).mapNotNull { index ->
      val item = array.optJSONObject(index) ?: return@mapNotNull null
      val id = item.optString("id")
      val title = item.optString("title").trim().take(220)
      if (!idPattern.matches(id) || title.isBlank()) return@mapNotNull null
      val artwork = Uri.parse(item.optString("artwork").take(1500))
      NouCarItem(
        id, title, item.optString("subtitle").take(160),
        if (artwork.scheme == "https" && artwork.host == "i.ytimg.com") artwork.toString() else "",
      )
    }
  }
}
