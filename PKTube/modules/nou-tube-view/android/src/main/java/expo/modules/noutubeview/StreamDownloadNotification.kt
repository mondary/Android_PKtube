package expo.modules.noutubeview

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import java.util.Locale

/** Progress for an active yt-dlp download; this is not a foreground service. */
internal class StreamDownloadNotification(private val context: Context, url: String) {
  private val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  private val id = url.hashCode()
  private val french = Locale.getDefault().language == "fr"
  private val channel = "pktube_stream_downloads"
  private var lastPercent = -2
  private var lastUpdate = 0L

  init {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(NotificationChannel(
        channel, if (french) "Téléchargements vidéo" else "Video downloads",
        NotificationManager.IMPORTANCE_LOW,
      ))
    }
  }

  private fun show(builder: NotificationCompat.Builder) {
    try { manager.notify(id, builder.build()) } catch (_: SecurityException) { }
  }

  private fun base(): NotificationCompat.Builder =
    NotificationCompat.Builder(context, channel)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOnlyAlertOnce(true)

  fun progress(value: Float) {
    val percent = if (value.isFinite() && value in 0f..100f) value.toInt() else -1
    val now = android.os.SystemClock.elapsedRealtime()
    if (percent == lastPercent && now - lastUpdate < 2000) return
    lastPercent = percent
    lastUpdate = now
    show(base()
      .setContentTitle(if (french) "Téléchargement vidéo" else "Video download")
      .setContentText(if (percent >= 0) "$percent %" else if (french) "Préparation…" else "Preparing…")
      .setOngoing(true)
      .setProgress(100, percent.coerceAtLeast(0), percent < 0))
  }

  fun complete(uri: String) {
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(Uri.parse(uri), "video/*")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    val action = PendingIntent.getActivity(
      context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    show(base().setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(if (french) "Téléchargement terminé" else "Download complete")
      .setContentText(if (french) "Enregistré dans Téléchargements" else "Saved to Downloads")
      .setOngoing(false).setAutoCancel(true).setContentIntent(action))
  }

  fun fail() {
    show(base().setSmallIcon(android.R.drawable.stat_notify_error)
      .setContentTitle(if (french) "Échec du téléchargement" else "Download failed")
      .setContentText(if (french) "Le site ou le flux a refusé le téléchargement." else "The site or stream could not be downloaded.")
      .setOngoing(false).setAutoCancel(true))
  }
}
