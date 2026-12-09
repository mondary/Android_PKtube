package expo.modules.noutubeview

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import org.json.JSONArray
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
 */
object NouUpdater {
  private const val REPO = "mondary/Android_PKtube"
  // The recent releases list, not releases/latest: two builds finishing out of
  // order leave GitHub's "latest" flag on an older version, which would tell
  // up-to-date apps to stay put. The newest comparable version wins instead.
  private const val API = "https://api.github.com/repos/$REPO/releases?per_page=10"
  private const val USER_AGENT = "PKTube-Updater"

  data class Release(
    val version: String,
    val apkUrl: String,
    val size: Long,
    val notes: String,
  )

  fun currentVersion(context: Context): String {
    return runCatching {
      context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
    }.getOrDefault("0")
  }

  /** True when `latest` is a newer dotted numeric version than `current`. */
  fun isNewer(latest: String, current: String): Boolean {
    fun parts(value: String) = value.trim().removePrefix("v").split('.').mapNotNull { it.toIntOrNull() }
    val a = parts(latest)
    val b = parts(current)
    if (a.isEmpty()) return false
    for (i in 0 until maxOf(a.size, b.size)) {
      val x = a.getOrElse(i) { 0 }
      val y = b.getOrElse(i) { 0 }
      if (x != y) return x > y
    }
    return false
  }

  /**
   * The newest release, found through the releases/latest redirect instead of
   * the API: the anonymous API allows 60 requests per hour per IP, and a whole
   * household shares one, so checks were answering 403. The redirect carries
   * the tag, and the workflow names the asset deterministically; no quota.
   */
  fun latestRelease(): Release? = redirectProbe() ?: apiProbe()

  private fun redirectProbe(): Release? {
    val conn = URL("https://github.com/$REPO/releases/latest").openConnection() as HttpURLConnection
    conn.instanceFollowRedirects = false
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.connectTimeout = 10_000
    conn.readTimeout = 15_000
    try {
      val tag = (if (conn.responseCode in 300..399) conn.getHeaderField("Location") else null)
        ?.substringAfterLast("/tag/", "")?.removePrefix("v")
      if (tag.isNullOrEmpty() || !tag.matches(Regex("\\d+(\\.\\d+)+"))) return null
      return Release(
        version = tag,
        apkUrl = "https://github.com/$REPO/releases/download/v$tag/PKTube-$tag-arm64.apk",
        size = 0L,
        notes = "",
      )
    } finally {
      conn.disconnect()
    }
  }

  private fun apiProbe(): Release? {
    val conn = URL(API).openConnection() as HttpURLConnection
    conn.setRequestProperty("User-Agent", USER_AGENT)
    conn.setRequestProperty("Accept", "application/vnd.github+json")
    conn.connectTimeout = 10_000
    conn.readTimeout = 15_000
    try {
      val code = conn.responseCode
      if (code == HttpURLConnection.HTTP_NOT_FOUND) {
        return null
      }
      if (code == 403) {
        throw IllegalStateException("GitHub limite temporairement les vérifications depuis votre réseau")
      }
      if (code !in 200..299) {
        throw IllegalStateException("GitHub a répondu $code")
      }
      val body = conn.inputStream.bufferedReader().use { it.readText() }
      val releases = JSONArray(body)
      var best: Release? = null
      for (i in 0 until releases.length()) {
        val json = releases.optJSONObject(i) ?: continue
        if (json.optBoolean("draft") || json.optBoolean("prerelease")) continue
        val version = json.optString("tag_name").removePrefix("v")
        val assets = json.optJSONArray("assets") ?: continue
        for (j in 0 until assets.length()) {
          val asset = assets.optJSONObject(j) ?: continue
          if (!asset.optString("name").endsWith(".apk", ignoreCase = true)) continue
          val candidate = Release(
            version = version,
            apkUrl = asset.optString("browser_download_url"),
            size = asset.optLong("size", 0L),
            notes = json.optString("body"),
          )
          if (best == null || isNewer(candidate.version, best.version)) best = candidate
          break
        }
      }
      return best
    } finally {
      conn.disconnect()
    }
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
