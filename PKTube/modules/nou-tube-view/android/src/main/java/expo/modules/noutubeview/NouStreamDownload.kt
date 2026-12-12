package expo.modules.noutubeview

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.Locale
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request

/** A playlist or a login page: only yt-dlp can turn that into a film. */
internal class UnsupportedStreamException(message: String) : Exception(message)

private class StreamHttpException(val code: Int, val retryable: Boolean) :
  IOException("HTTP $code")

/**
 * Saves a stream the player can already read by copying the bytes the site
 * serves, with the player's referer, user agent and cookies. No extractor
 * stands in between: a stream that plays in PK Vidéocaster is buffered whole
 * on disk, including retries that resume where the network stopped, and only
 * then appears in Downloads.
 */
internal class NouStreamDownload(private val context: Context) {
  data class Result(val savedPath: String, val fileName: String)

  companion object {
    private const val MOBILE_UA =
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    private const val MAX_ATTEMPTS = 3
    private const val BUFFER_SIZE = 512 * 1024
    private const val STALE_PART_AGE_MS = 24L * 60 * 60 * 1000

    private val MEDIA_EXTENSIONS = setOf(
      "mp4", "m4v", "webm", "mkv", "mov", "ts",
      "mp3", "m4a", "aac", "ogg", "opus", "flac", "wav",
    )

    private val MIME_BY_EXTENSION = mapOf(
      "mp4" to "video/mp4",
      "m4v" to "video/mp4",
      "webm" to "video/webm",
      "mkv" to "video/x-matroska",
      "mov" to "video/quicktime",
      "ts" to "video/mp2t",
      "mp3" to "audio/mpeg",
      "m4a" to "audio/mp4",
      "aac" to "audio/aac",
      "ogg" to "audio/ogg",
      "opus" to "audio/opus",
      "flac" to "audio/flac",
      "wav" to "audio/wav",
    )
  }

  fun download(
    url: String,
    title: String,
    referer: String,
    userAgent: String,
    cookies: String,
    onProgress: (percent: Float, etaSeconds: Long, line: String) -> Unit,
  ): Result {
    cleanupStaleParts()
    val tempDir = File(context.cacheDir, "stream-download-${System.currentTimeMillis()}").apply { mkdirs() }
    val french = Locale.getDefault().language == "fr"
    val client = OkHttpClient.Builder()
      .connectTimeout(30, TimeUnit.SECONDS)
      .readTimeout(60, TimeUnit.SECONDS)
      .followRedirects(true)
      .followSslRedirects(true)
      .apply { NouProxy.javaProxy()?.let { proxy(it) } }
      .build()

    try {
      var file: File? = null
      var mime = "video/mp4"
      var total = -1L
      var attempt = 0
      while (true) {
        attempt++
        val existing = file?.takeIf { it.isFile }?.length() ?: 0L
        val request = buildRequest(url, referer, userAgent, cookies, existing)
        try {
          client.newCall(request).execute().use { response ->
            if (response.code == 416 && existing > 0) {
              // The server says there is nothing left: the file is complete.
            } else if (!response.isSuccessful) {
              val retryable = response.code >= 500 || response.code == 408 || response.code == 429
              throw StreamHttpException(response.code, retryable)
            } else {
              val contentType = response.header("Content-Type").orEmpty().substringBefore(';').trim().lowercase()
              if (contentType.contains("mpegurl") || contentType.contains("dash+xml") ||
                contentType.startsWith("text/")
              ) {
                throw UnsupportedStreamException("Not a direct media file ($contentType)")
              }
              val extension = file?.extension ?: extensionFor(url, contentType)
              if (file == null) {
                file = File(tempDir, "download.$extension")
                mime = mimeFor(extension)
              }
              val body = response.body ?: throw IOException("Empty response")
              val append = response.code == 206 && existing > 0
              val expected = body.contentLength()
              total = if (expected >= 0) {
                if (append) existing + expected else expected
              } else {
                -1L
              }
              val startedAt = SystemClock.elapsedRealtime()
              var reportedAt = 0L
              var written = if (append) existing else 0L
              FileOutputStream(file!!, append).use { output ->
                body.byteStream().use { input ->
                  val buffer = ByteArray(BUFFER_SIZE)
                  while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    output.write(buffer, 0, read)
                    written += read
                    val now = SystemClock.elapsedRealtime()
                    if (now - reportedAt >= 400) {
                      reportedAt = now
                      report(written, total, startedAt, now, french, onProgress)
                    }
                  }
                }
              }
              if (total > 0 && written < total) throw IOException("Truncated download")
              onProgress(100f, 0L, "100 %")
            }
          }

          val completed = file ?: throw IOException("No downloaded file")
          if (total > 0 && completed.length() < total) throw IOException("Truncated download")
          val fileName = safeFileName(title, url, completed.extension)
          val savedUri = publish(completed, fileName, mime)
          return Result(savedUri.toString(), fileName)
        } catch (error: UnsupportedStreamException) {
          throw error
        } catch (error: StreamHttpException) {
          if (!error.retryable || attempt >= MAX_ATTEMPTS) throw error
        } catch (error: IOException) {
          if (attempt >= MAX_ATTEMPTS) throw error
        }
        Thread.sleep(if (attempt == 1) 500 else 1_500)
      }
    } finally {
      tempDir.deleteRecursively()
    }
  }

  private fun buildRequest(url: String, referer: String, userAgent: String, cookies: String, existing: Long): Request =
    Request.Builder()
      .url(url)
      .apply {
        if (referer.startsWith("http://") || referer.startsWith("https://")) {
          header("Referer", referer)
          runCatching { java.net.URI(referer) }.getOrNull()?.let { uri ->
            uri.rawAuthority?.let { header("Origin", "${uri.scheme}://$it") }
          }
        }
        header("User-Agent", userAgent.ifBlank { MOBILE_UA })
        if (cookies.isNotBlank()) header("Cookie", cookies)
        if (existing > 0) header("Range", "bytes=$existing-")
      }
      .build()

  private fun report(
    written: Long,
    total: Long,
    startedAt: Long,
    now: Long,
    french: Boolean,
    onProgress: (percent: Float, etaSeconds: Long, line: String) -> Unit,
  ) {
    val percent = if (total > 0) (written * 100 / total).toFloat() else -1f
    val elapsed = (now - startedAt).coerceAtLeast(1)
    val eta = if (total > written && written > 0) ((total - written) * elapsed / written / 1000) else 0L
    val line = if (total > 0) "${percent.toInt()} %" else if (french) "Chargement…" else "Buffering…"
    onProgress(percent, eta, line)
  }

  private fun extensionFor(url: String, contentType: String): String {
    if (contentType.contains("mpegurl") || contentType.contains("dash+xml")) {
      throw UnsupportedStreamException("Playlist")
    }
    val byType = when {
      contentType.startsWith("audio/mpeg") -> "mp3"
      contentType.contains("audio/mp4") || contentType.contains("m4a") -> "m4a"
      contentType.contains("mp4") -> "mp4"
      contentType == "video/mp2t" || contentType == "video/mpeg" -> "ts"
      contentType.contains("webm") -> "webm"
      contentType.contains("matroska") -> "mkv"
      contentType.contains("quicktime") -> "mov"
      contentType.contains("ogg") -> "ogg"
      contentType.contains("opus") -> "opus"
      contentType.contains("aac") -> "aac"
      contentType.contains("flac") -> "flac"
      contentType.contains("wav") -> "wav"
      else -> ""
    }
    if (byType.isNotEmpty()) return byType
    val pathExtension = url.substringBefore('?').substringBefore('#').substringAfterLast('.', "").lowercase()
    return if (pathExtension in MEDIA_EXTENSIONS) pathExtension else "mp4"
  }

  private fun mimeFor(extension: String): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
      ?: MIME_BY_EXTENSION[extension]
      ?: "application/octet-stream"

  private fun safeFileName(title: String, url: String, extension: String): String {
    var base = title.trim().ifBlank {
      url.substringBefore('?').substringBefore('#').substringAfterLast('/', "")
    }
    val dot = base.lastIndexOf('.')
    if (dot > 0 && base.substring(dot + 1).lowercase() in MEDIA_EXTENSIONS) {
      base = base.substring(0, dot)
    }
    base = base
      .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), " ")
      .replace(Regex("\\s+"), " ")
      .trim()
      .trim('.')
    if (base.isBlank() || base == "." || base == "..") base = "video"
    return "${base.take(80).trimEnd('.', ' ')}.$extension"
  }

  private fun publish(source: File, fileName: String, mime: String): Uri {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      publishToMediaStore(source, fileName, mime)
    } else {
      publishToLegacyDownloads(source, fileName)
    }
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun publishToMediaStore(source: File, fileName: String, mime: String): Uri {
    val resolver = context.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, fileName)
      put(MediaStore.Downloads.MIME_TYPE, mime)
      put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
    val uri = resolver.insert(collection, values) ?: throw IOException("Failed to create download entry")
    try {
      resolver.openOutputStream(uri)?.use { output ->
        source.inputStream().use { input -> input.copyTo(output) }
      } ?: throw IOException("Failed to open MediaStore output stream")
      values.clear()
      values.put(MediaStore.Downloads.IS_PENDING, 0)
      resolver.update(uri, values, null, null)
      return uri
    } catch (error: Throwable) {
      resolver.delete(uri, null, null)
      throw error
    }
  }

  @Suppress("DEPRECATION")
  private fun publishToLegacyDownloads(source: File, fileName: String): Uri {
    val directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    if (!directory.isDirectory && !directory.mkdirs()) throw IOException("Downloads folder is unavailable")
    val base = fileName.substringBeforeLast('.')
    val extension = fileName.substringAfterLast('.', "mp4")
    var target = File(directory, fileName)
    var index = 1
    while (target.exists()) target = File(directory, "$base (${index++}).$extension")
    source.inputStream().use { input ->
      target.outputStream().use { output -> input.copyTo(output) }
    }
    return Uri.fromFile(target)
  }

  private fun cleanupStaleParts() {
    val now = System.currentTimeMillis()
    runCatching {
      context.cacheDir.listFiles { file ->
        file.name.startsWith("stream-download-") && now - file.lastModified() > STALE_PART_AGE_MS
      }?.forEach { it.deleteRecursively() }
    }
  }
}
