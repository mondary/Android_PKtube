package com.mondary.pktubetv

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Separate release channel: never offers the phone APK to the TV. */
class TvUpdater(private val activity: Activity) {
  private val api = "https://api.github.com/repos/mondary/Android_PKtube/releases?per_page=100"
  private val assetPattern = Regex("^PKTube-TV-(\\d{4})\\.(\\d{2})\\.(\\d+)-arm64\\.apk$")
  private var pending: File? = null

  fun check() {
    toast("Recherche d’une mise à jour TV…")
    Thread {
      try {
        val conn = URL(api).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 15000
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        conn.setRequestProperty("User-Agent", "PKTube-TV")
        val body = try {
          if (conn.responseCode != 200) throw IllegalStateException("GitHub HTTP ${conn.responseCode}")
          conn.inputStream.bufferedReader().use { it.readText() }
        } finally { conn.disconnect() }
        val releases = JSONArray(body)
        var bestCode = 0L
        var bestUrl = ""
        var bestName = ""
        for (i in 0 until releases.length()) {
          val release = releases.getJSONObject(i)
          if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue
          val assets = release.optJSONArray("assets") ?: continue
          for (j in 0 until assets.length()) {
            val asset = assets.getJSONObject(j)
            val name = asset.optString("name")
            val match = assetPattern.matchEntire(name) ?: continue
            val code = match.groupValues[1].toLong() * 100000L +
              match.groupValues[2].toLong() * 1000L + match.groupValues[3].toLong()
            val url = asset.optString("browser_download_url")
            val parsed = Uri.parse(url)
            if (parsed.scheme != "https" || parsed.host != "github.com" ||
              !parsed.path.orEmpty().startsWith("/mondary/Android_PKtube/releases/download/") ||
              !parsed.path.orEmpty().endsWith("/$name") || asset.optString("state") != "uploaded") continue
            if (code > bestCode) { bestCode = code; bestUrl = url; bestName = name }
          }
        }
        activity.runOnUiThread {
          if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
          if (bestCode == 0L) toast("Aucune version TV publiée pour le moment.")
          else if (bestCode <= currentVersion()) toast("PKTube TV est déjà à jour.")
          else AlertDialog.Builder(activity)
            .setTitle("Mise à jour PKTube TV")
            .setMessage("$bestName\nTélécharger et installer cette version ?")
            .setNegativeButton("Annuler", null)
            .setPositiveButton("Télécharger") { _, _ -> download(bestUrl) }
            .show()
        }
      } catch (e: Exception) {
        activity.runOnUiThread { toast("Vérification impossible : ${e.message ?: "erreur réseau"}") }
      }
    }.start()
  }

  private fun currentVersion(): Long {
    val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
    return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
  }

  private fun download(url: String) {
    toast("Téléchargement de la mise à jour TV…")
    Thread {
      try {
        val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
        val target = File(dir, "pktube-tv-update.apk")
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 60000
        try {
          if (conn.responseCode != 200) throw IllegalStateException("Téléchargement HTTP ${conn.responseCode}")
          conn.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
        } finally { conn.disconnect() }
        validate(target)
        pending = target
        activity.runOnUiThread { install(target) }
      } catch (e: Exception) {
        activity.runOnUiThread { toast("Mise à jour impossible : ${e.message ?: "erreur"}") }
      }
    }.start()
  }

  @Suppress("DEPRECATION")
  private fun validate(file: File) {
    val pm = activity.packageManager
    val flag = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val archive = pm.getPackageArchiveInfo(file.absolutePath, flag)
      ?: throw IllegalStateException("APK invalide")
    val installed = pm.getPackageInfo(activity.packageName, flag)
    val newCode = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
    val installedCode = if (Build.VERSION.SDK_INT >= 28) installed.longVersionCode else installed.versionCode.toLong()
    val newCerts = if (Build.VERSION.SDK_INT >= 28) archive.signingInfo?.apkContentsSigners else archive.signatures
    val oldCerts = if (Build.VERSION.SDK_INT >= 28) installed.signingInfo?.apkContentsSigners else installed.signatures
    if (archive.packageName != activity.packageName || newCode <= installedCode ||
      newCerts.isNullOrEmpty() || oldCerts.isNullOrEmpty() ||
      newCerts.map { it.toCharsString() }.toSet() != oldCerts.map { it.toCharsString() }.toSet()) {
      throw IllegalStateException("APK incompatible ou signature incorrecte")
    }
  }

  private fun install(file: File) {
    if (activity.isFinishing || activity.isDestroyed) return
    if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
      AlertDialog.Builder(activity)
        .setMessage("Autorise PKTube TV à installer des applications, puis relance la recherche de mise à jour.")
        .setNegativeButton("Annuler", null)
        .setPositiveButton("Ouvrir les réglages") { _, _ ->
          activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
        }.show()
      return
    }
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", file)
    val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    try { activity.startActivity(intent) }
    catch (_: Exception) { toast("Impossible d’ouvrir l’installateur Android.") }
  }

  private fun toast(text: String) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()
}
