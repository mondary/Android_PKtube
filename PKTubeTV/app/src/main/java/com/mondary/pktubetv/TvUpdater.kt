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
  data class UpdateInfo(
    val version: String,
    val code: Long,
    val assetName: String,
    val url: String,
  )

  private val api = "https://api.github.com/repos/mondary/Android_PKtube/releases?per_page=100"
  private val atom = "https://github.com/mondary/Android_PKtube/releases.atom"
  private val downloadBase = "https://github.com/mondary/Android_PKtube/releases/download"
  private val assetPattern = Regex("^PKTube-TV-(\\d{4})\\.(\\d{2})\\.(\\d+)-arm64\\.apk$")
  private val atomTagPattern = Regex("/releases/tag/tv-v((\\d{4})\\.(\\d{2})\\.(\\d+))")
  private var pendingFile: File? = null
  private var waitingForPermission = false

  fun currentVersionName(): String = runCatching {
    activity.packageManager.getPackageInfo(activity.packageName, 0).versionName.orEmpty()
  }.getOrDefault("")

  /** Resumes installation after the user returns from TV Settings granting unknown sources. */
  fun resumePendingInstall() {
    if (!waitingForPermission) return
    val file = pendingFile ?: return
    if (!file.exists()) {
      waitingForPermission = false
      return
    }
    if (Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()) {
      waitingForPermission = false
      install(file)
    }
  }

  fun check(silent: Boolean = false, onAvailable: ((UpdateInfo) -> Unit)? = null) {
    if (!silent) toast("Recherche d’une mise à jour TV…")
    Thread {
      try {
        val latest = findLatestFromApi() ?: findLatestFromAtom()
        val current = currentVersion()
        activity.runOnUiThread {
          if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
          if (latest != null && latest.code > current) {
            onAvailable?.invoke(latest)
            if (!silent) promptInstall(latest)
          } else if (!silent) {
            if (latest == null) {
              toast("Aucune version TV publiée pour le moment.")
            } else {
              val v = currentVersionName().ifBlank { current.toString() }
              toast("PKTube TV $v est déjà à jour.")
            }
          }
        }
      } catch (e: Exception) {
        if (!silent) {
          activity.runOnUiThread { toast("Vérification impossible : ${e.message ?: "erreur réseau"}") }
        }
      }
    }.start()
  }

  fun promptInstall(update: UpdateInfo) {
    if (activity.isFinishing || activity.isDestroyed) return
    AlertDialog.Builder(activity)
      .setTitle("Mise à jour PKTube TV")
      .setMessage("Version ${update.version} disponible (${update.assetName}).\nTélécharger et installer cette version ?")
      .setNegativeButton("Annuler", null)
      .setPositiveButton("Télécharger") { _, _ -> download(update.url) }
      .show()
  }

  private fun findLatestFromApi(): UpdateInfo? = runCatching {
    val conn = URL(api).openConnection() as HttpURLConnection
    conn.connectTimeout = 15_000
    conn.readTimeout = 15_000
    conn.setRequestProperty("Accept", "application/vnd.github+json")
    conn.setRequestProperty("User-Agent", "PKTube-TV")
    val body = try {
      if (conn.responseCode != 200) return@runCatching null
      conn.inputStream.bufferedReader().use { it.readText() }
    } finally {
      conn.disconnect()
    }
    val releases = JSONArray(body)
    var best: UpdateInfo? = null
    for (i in 0 until releases.length()) {
      val release = releases.getJSONObject(i)
      if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue
      val assets = release.optJSONArray("assets") ?: continue
      for (j in 0 until assets.length()) {
        val asset = assets.getJSONObject(j)
        val name = asset.optString("name")
        val match = assetPattern.matchEntire(name) ?: continue
        val version = "${match.groupValues[1]}.${match.groupValues[2]}.${match.groupValues[3]}"
        val code = toVersionCode(match.groupValues[1], match.groupValues[2], match.groupValues[3])
        val url = asset.optString("browser_download_url")
        val parsed = Uri.parse(url)
        if (parsed.scheme != "https" || parsed.host != "github.com" ||
          !parsed.path.orEmpty().startsWith("/mondary/Android_PKtube/releases/download/") ||
          !parsed.path.orEmpty().endsWith("/$name") || asset.optString("state") != "uploaded"
        ) continue
        if (best == null || code > best.code) {
          best = UpdateInfo(version, code, name, url)
        }
      }
    }
    best
  }.getOrNull()

  /** Quota-free fallback when the unauthenticated GitHub REST API answers 403. */
  private fun findLatestFromAtom(): UpdateInfo? {
    val conn = URL(atom).openConnection() as HttpURLConnection
    conn.connectTimeout = 15_000
    conn.readTimeout = 15_000
    conn.setRequestProperty("User-Agent", "PKTube-TV")
    conn.setRequestProperty("Accept", "application/atom+xml, text/html;q=0.9")
    val body = try {
      if (conn.responseCode !in 200..299) throw IllegalStateException("GitHub HTTP ${conn.responseCode}")
      conn.inputStream.bufferedReader().use { it.readText() }
    } finally {
      conn.disconnect()
    }
    val candidates = atomTagPattern.findAll(body).map { match ->
      val version = match.groupValues[1]
      val code = toVersionCode(match.groupValues[2], match.groupValues[3], match.groupValues[4])
      val assetName = "PKTube-TV-$version-arm64.apk"
      val url = "$downloadBase/tv-v$version/$assetName"
      UpdateInfo(version, code, assetName, url)
    }.distinctBy { it.version }.sortedByDescending { it.code }.toList()
    return candidates.firstOrNull { headOk(it.url) }
  }

  private fun headOk(url: String): Boolean = runCatching {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.requestMethod = "HEAD"
    conn.instanceFollowRedirects = true
    conn.connectTimeout = 10_000
    conn.readTimeout = 10_000
    conn.setRequestProperty("User-Agent", "PKTube-TV")
    try {
      conn.responseCode in 200..299
    } finally {
      conn.disconnect()
    }
  }.getOrDefault(false)

  private fun toVersionCode(year: String, month: String, patch: String): Long =
    year.toLong() * 100_000L + month.toLong() * 1_000L + patch.toLong()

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
        if (target.exists()) target.delete()
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = true
        conn.connectTimeout = 15_000
        conn.readTimeout = 60_000
        conn.setRequestProperty("User-Agent", "PKTube-TV")
        try {
          if (conn.responseCode !in 200..299) throw IllegalStateException("Téléchargement HTTP ${conn.responseCode}")
          conn.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
        } finally {
          conn.disconnect()
        }
        if (target.length() <= 0L) throw IllegalStateException("Fichier téléchargé vide")
        validate(target)
        pendingFile = target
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
      newCerts.map { it.toCharsString() }.toSet() != oldCerts.map { it.toCharsString() }.toSet()
    ) {
      throw IllegalStateException("APK incompatible ou signature incorrecte")
    }
  }

  @Suppress("DEPRECATION")
  private fun install(file: File) {
    if (activity.isFinishing || activity.isDestroyed) return
    if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
      waitingForPermission = true
      AlertDialog.Builder(activity)
        .setTitle("Autorisation requise")
        .setMessage("Autorise PKTube TV à installer des applications dans les réglages Android TV, puis reviens ici : l’installation se lancera automatiquement.")
        .setNegativeButton("Annuler") { _, _ -> waitingForPermission = false }
        .setPositiveButton("Ouvrir les réglages") { _, _ ->
          val opened = runCatching {
            activity.startActivity(
              Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")),
            )
          }.isSuccess
          if (!opened) {
            toast("Ouvre Paramètres → Applis → Accès spécial → Installer des applis inconnues → PKTube TV.")
          }
        }.show()
      return
    }
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", file)
    val viewIntent = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    if (runCatching { activity.startActivity(viewIntent) }.isSuccess) return
    val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE)
      .setData(uri)
      .putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    if (runCatching { activity.startActivity(installIntent) }.isFailure) {
      toast("Impossible d’ouvrir l’installateur Android TV.")
    }
  }

  private fun toast(text: String) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()
}
