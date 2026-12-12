package expo.modules.noutubeview

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * In-app updater for PKTube.
 *
 * GitHub Releases is the source of truth: the newest release must carry an
 * `.apk` asset. The APK is downloaded to the app cache and handed to Android's
 * package installer through a FileProvider. Android still shows its own
 * "install this app?" confirmation; a normal app cannot install silently.
 *
 * The anonymous GitHub API allows 60 requests an hour per IP and answers 403
 * once it is spent. The updater therefore reads the public releases Atom feed
 * (HTML, no quota): the stable tag comes from the releases/latest redirect,
 * the Dev tag from the feed itself, and the asset URL follows the release
 * naming convention.
 */
object NouUpdater {
  private const val REPO = "mondary/Android_PKtube"
  private const val FEED = "https://github.com/$REPO/releases.atom"
  private const val LATEST = "https://github.com/$REPO/releases/latest"
  private const val DOWNLOAD = "https://github.com/$REPO/releases/download"
  private const val USER_AGENT = "PKTube-Updater"

  data class Release(
    val version: String,
    val apkUrl: String,
    val size: Long,
    val notes: String,
  )

  private data class FeedEntry(val version: String, val notes: String)

  fun currentVersion(context: Context): String {
    return runCatching {
      context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
    }.getOrDefault("0")
  }

  /** True when `latest` is a newer dotted numeric version than `current`. */
  fun isNewer(latest: String, current: String): Boolean {
    val a = versionParts(latest)
    val b = versionParts(current)
    if (a.isEmpty()) return false
    for (i in 0 until maxOf(a.size, b.size)) {
      val x = a.getOrElse(i) { 0 }
      val y = b.getOrElse(i) { 0 }
      if (x != y) return x > y
    }
    return false
  }

  fun latestRelease(includePrereleases: Boolean = false): Release? {
    val entries = feedEntries()
    if (entries.isEmpty()) return null
    // A release is only proposed once its APK is really there: a tag pushed
    // ahead of its asset must not send the updater to a 404.
    if (includePrereleases) {
      val newest = entries.sortedWith { a, b -> compareVersions(b.version, a.version) }
      for (entry in newest.take(5)) {
        val apk = "$DOWNLOAD/v${entry.version}/PKTube-${entry.version}-arm64.apk"
        if (apkAvailable(apk)) return Release(entry.version, apk, 0L, entry.notes)
      }
      return null
    }
    val stable = latestStableVersion() ?: return null
    val apk = "$DOWNLOAD/v$stable/PKTube-$stable-arm64.apk"
    if (!apkAvailable(apk)) return null
    val entry = entries.firstOrNull { it.version == stable } ?: FeedEntry(stable, "")
    return Release(entry.version, apk, 0L, entry.notes)
  }

  /** A release asset that is not online yet answers 404; GitHub follows the redirect itself. */
  private fun apkAvailable(url: String): Boolean = runCatching {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.requestMethod = "HEAD"
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.instanceFollowRedirects = true
    conn.connectTimeout = 10_000
    conn.readTimeout = 15_000
    try {
      conn.responseCode in 200..299
    } finally {
      conn.disconnect()
    }
  }.getOrDefault(false)

  private fun versionParts(value: String) =
    value.trim().removePrefix("v").split('.').mapNotNull { it.toIntOrNull() }

  private fun compareVersions(a: String, b: String): Int {
    val pa = versionParts(a)
    val pb = versionParts(b)
    for (i in 0 until maxOf(pa.size, pb.size)) {
      val x = pa.getOrElse(i) { 0 }
      val y = pb.getOrElse(i) { 0 }
      if (x != y) return x.compareTo(y)
    }
    return 0
  }

  /** The newest non-prerelease tag, via the public releases/latest redirect. */
  private fun latestStableVersion(): String? = runCatching {
    val conn = URL(LATEST).openConnection() as HttpURLConnection
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.instanceFollowRedirects = true
    conn.connectTimeout = 10_000
    conn.readTimeout = 15_000
    try {
      if (conn.responseCode !in 200..299) {
        null
      } else {
        val tag = conn.url.toString().substringAfterLast("/tag/", "")
        tag.removePrefix("v").ifBlank { null }
      }
    } finally {
      conn.disconnect()
    }
  }.getOrNull()

  private fun feedEntries(): List<FeedEntry> {
    val body = httpGet(FEED)
    return Regex("<entry>([\\s\\S]*?)</entry>").findAll(body).mapNotNull { match ->
      val entry = match.groupValues[1]
      val tag = Regex("/releases/tag/([^\"<]+)").find(entry)?.groupValues?.get(1)
        ?: return@mapNotNull null
      val version = tag.removePrefix("v")
      val content = Regex("<content type=\"html\">([\\s\\S]*?)</content>")
        .find(entry)
        ?.groupValues
        ?.get(1)
        .orEmpty()
      FeedEntry(version, htmlToText(content))
    }.toList()
  }

  private fun httpGet(url: String): String {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.setRequestProperty("Accept", "application/atom+xml, text/html;q=0.9")
    conn.instanceFollowRedirects = true
    conn.connectTimeout = 10_000
    conn.readTimeout = 15_000
    try {
      val code = conn.responseCode
      if (code !in 200..299) {
        throw IllegalStateException("GitHub a répondu $code")
      }
      return conn.inputStream.bufferedReader().use { it.readText() }
    } finally {
      conn.disconnect()
    }
  }

  private fun htmlToText(html: String): String {
    var text = html
      .replace("&lt;", "<")
      .replace("&gt;", ">")
      .replace("&quot;", "\"")
      .replace("&#39;", "'")
      .replace("&#x27;", "'")
    text = Regex("&#(\\d+);").replace(text) { match ->
      match.groupValues[1].toIntOrNull()?.toChar()?.toString() ?: match.value
    }
    text = Regex("&#x([0-9a-fA-F]+);").replace(text) { match ->
      match.groupValues[1].toIntOrNull(16)?.toChar()?.toString() ?: match.value
    }
    text = text.replace("&amp;", "&")
    text = Regex("<br\\s*/?>", RegexOption.IGNORE_CASE).replace(text, "\n")
    text = Regex("</li\\s*>", RegexOption.IGNORE_CASE).replace(text, "\n")
    text = Regex("<li[^>]*>", RegexOption.IGNORE_CASE).replace(text, "• ")
    text = Regex("<[^>]+>").replace(text, "")
    return text.replace(Regex("\\n{3,}"), "\n\n").trim()
  }

  fun download(context: Context, url: String, onProgress: (Int) -> Unit): File {
    val file = File(context.cacheDir, "pktube-update.apk")
    if (file.exists() && !file.delete()) {
      throw IllegalStateException("Impossible de remplacer l'APK précédent")
    }
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.instanceFollowRedirects = true
    conn.connectTimeout = 15_000
    conn.readTimeout = 30_000
    try {
      val code = conn.responseCode
      if (code !in 200..299) {
        if (file.exists()) file.delete()
        throw IllegalStateException(if (code == 404) "APK introuvable (HTTP 404)" else "HTTP $code")
      }
      val total = conn.contentLengthLong
      conn.inputStream.use { input ->
        FileOutputStream(file).use { output ->
          val buffer = ByteArray(64 * 1024)
          var read: Int
          var done = 0L
          var lastPercent = -1
          while (input.read(buffer).also { read = it } > 0) {
            output.write(buffer, 0, read)
            done += read
            if (total > 0) {
              val percent = ((done * 100) / total).toInt()
              if (percent != lastPercent) {
                lastPercent = percent
                onProgress(percent)
              }
            }
          }
        }
      }
      if (file.length() == 0L) {
        throw IllegalStateException("Le fichier téléchargé est vide")
      }
      return file
    } finally {
      conn.disconnect()
    }
  }

  fun install(context: Context, file: File) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.updater", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    context.startActivity(intent)
  }
}
