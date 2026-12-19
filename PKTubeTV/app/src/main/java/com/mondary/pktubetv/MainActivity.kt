package com.mondary.pktubetv

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.media3.ui.PlayerView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.gms.cast.tv.CastReceiverContext

/**
 * The first television shell: a remote-only home with two doors, YouTube and
 * PK Vidéocaster. Each opens a WebView that the D-pad can drive, with the
 * remote's media keys driving the page's own video element.
 */
class MainActivity : Activity() {
  private lateinit var root: FrameLayout
  private var web: WebView? = null
  private var customView: View? = null
  private var customViewCallback: WebChromeClient.CustomViewCallback? = null
  private var castPlayback: CastPlayback? = null
  private var castReady = false
  private var casting = false
  private var phone: PhoneReceiver? = null
  private var remotePlayer: RemotePlayer? = null
  private val updater by lazy { TvUpdater(this) }
  private var availableUpdate: TvUpdater.UpdateInfo? = null

  // A television browser identity: YouTube serves its 10-foot player to it.
  private val tvUserAgent =
    "Mozilla/5.0 (Linux; Android 9; SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) " +
      "Chrome/74.0.3729.157 Safari/537.36"

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    root = FrameLayout(this).apply {
      setBackgroundColor(Color.BLACK)
      isFocusable = false
    }
    setContentView(root)
    castReady = runCatching {
      CastReceiverContext.initInstance(applicationContext)
      castPlayback = CastPlayback(this, ::showCastPlayer)
    }.isSuccess
    if (!handleCastIntent(intent) && !handleIntent(intent)) showHome()
  }

  override fun onStart() {
    super.onStart()
    if (castReady) runCatching { CastReceiverContext.getInstance().start() }
  }

  override fun onResume() {
    super.onResume()
    updater.resumePendingInstall()
  }

  override fun onStop() {
    if (phone != null) showHome()
    if (castReady) runCatching { CastReceiverContext.getInstance().stop() }
    super.onStop()
  }

  @Deprecated("Deprecated in Java")
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (!handleCastIntent(intent)) handleIntent(intent)
  }

  private fun handleCastIntent(intent: Intent?): Boolean =
    intent != null && runCatching { castPlayback?.handle(intent) == true }.getOrDefault(false)

  private fun showCastPlayer(view: PlayerView) {
    stopReceiving()
    web?.let {
      root.removeView(it)
      it.destroy()
    }
    web = null
    root.removeAllViews()
    casting = true
    root.addView(view, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT,
    ))
    view.requestFocus()
  }

  /** A YouTube link sent from another TV app opens straight in the shell. */
  private fun handleIntent(intent: Intent?): Boolean {
    val uri = intent?.data ?: return false
    if (uri.scheme != "http" && uri.scheme != "https") return false
    val host = uri.host?.lowercase() ?: return false
    if (host != "youtube.com" && !host.endsWith(".youtube.com") &&
        host != "youtu.be" && !host.endsWith(".youtu.be")) return false
    openWebView("YouTube", uri.toString())
    return true
  }

  override fun onDestroy() {
    stopReceiving()
    castPlayback?.release()
    web?.let {
      root.removeView(it)
      it.destroy()
    }
    web = null
    super.onDestroy()
  }

  // The remote's Back button must not be swallowed by the page: on a TV it
  // means "leave this screen", not "close the app".
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode == KeyEvent.KEYCODE_BACK && (web != null || casting || phone != null)) {
      if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) onBackPressed()
      return true
    }
    if (event.action == KeyEvent.ACTION_DOWN && remotePlayer?.key(event.keyCode) == true) return true
    return super.dispatchKeyEvent(event)
  }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

  private fun showHome() {
    stopReceiving()
    if (casting) castPlayback?.stop()
    casting = false
    customView?.let { hideFullscreen() }
    web?.let {
      root.removeView(it)
      it.destroy()
      web = null
    }
    root.removeAllViews()

    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(20), dp(12), dp(20), dp(12))
    }

    column.addView(TextView(this).apply {
      text = getString(R.string.home_title)
      setTextColor(Color.WHITE)
      textSize = 44f
      letterSpacing = 0.02f
    }, LinearLayout.LayoutParams(
      ViewGroup.LayoutParams.WRAP_CONTENT,
      ViewGroup.LayoutParams.WRAP_CONTENT,
    ).apply { bottomMargin = dp(8) })

    val version = updater.currentVersionName()
    if (version.isNotBlank()) {
      column.addView(TextView(this).apply {
        text = "v$version"
        setTextColor(0xFFA1A1AA.toInt())
        textSize = 16f
      }, LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
      ).apply { bottomMargin = dp(32) })
    }

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
    }

    row.addView(homeButton(getString(R.string.open_youtube)) { openYouTube() })
    row.addView(homeButton(getString(R.string.open_videocaster)) { openVideocaster() })

    column.addView(row)
    column.addView(homeButton("Recevoir · PKTube") { receive() }.apply {
      textSize = 21f
      setPadding(dp(32), dp(14), dp(32), dp(14))
    }, LinearLayout.LayoutParams(
      ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
    ).apply { topMargin = dp(18) })
    val updateButton = homeButton(
      availableUpdate?.let { "Mettre à jour vers v${it.version}" } ?: "Vérifier les mises à jour",
    ) {
      val ready = availableUpdate
      if (ready != null) updater.promptInstall(ready) else updater.check(silent = false) { found ->
        availableUpdate = found
      }
    }.apply {
      textSize = 18f
      setPadding(dp(28), dp(12), dp(28), dp(12))
    }
    column.addView(updateButton, LinearLayout.LayoutParams(
      ViewGroup.LayoutParams.WRAP_CONTENT,
      ViewGroup.LayoutParams.WRAP_CONTENT,
    ).apply { topMargin = dp(24) })
    root.addView(column, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT,
      FrameLayout.LayoutParams.MATCH_PARENT,
    ))

    row.getChildAt(0).requestFocus()
    updater.check(silent = true) { found ->
      availableUpdate = found
      updateButton.text = "Mettre à jour vers v${found.version}"
    }
  }

  private fun homeButton(label: String, onClick: () -> Unit): Button = Button(this).apply {
    text = label
    textSize = 26f
    setTextColor(Color.WHITE)
    isAllCaps = false
    isFocusable = true
    isFocusableInTouchMode = true
    setPadding(dp(40), dp(24), dp(40), dp(24))
    background = GradientDrawable().apply {
      cornerRadius = dp(18).toFloat()
      setColor(0xFF17181C.toInt())
      setStroke(dp(2), 0xFF303138.toInt())
    }
    setOnFocusChangeListener { _, focused ->
      background = GradientDrawable().apply {
        cornerRadius = dp(18).toFloat()
        setColor(if (focused) 0xFF202127.toInt() else 0xFF17181C.toInt())
        setStroke(dp(if (focused) 4 else 2), if (focused) 0xFF818CF8.toInt() else 0xFF303138.toInt())
      }
    }
    setOnClickListener { onClick() }
    layoutParams = LinearLayout.LayoutParams(
      ViewGroup.LayoutParams.WRAP_CONTENT,
      ViewGroup.LayoutParams.WRAP_CONTENT,
    ).apply { marginEnd = dp(32) }
  }

  private fun stopReceiving() {
    phone?.close()
    phone = null
    remotePlayer?.release()
    remotePlayer = null
    root.keepScreenOn = false
  }

  private fun receive() {
    root.removeAllViews()
    root.keepScreenOn = true
    val receiver = PhoneReceiver(this, waiting = { address, code ->
      val panel = LinearLayout(this).apply {
        gravity = Gravity.CENTER
        orientation = LinearLayout.VERTICAL
      }
      fun line(text: String, size: Float, color: Int = Color.WHITE) {
        panel.addView(TextView(this).apply {
          this.text = text
          textSize = size
          setTextColor(color)
          gravity = Gravity.CENTER
          setPadding(dp(24), dp(6), dp(24), dp(6))
        })
      }
      line("PKTube TV", 28f)
      line("Sur le téléphone, ouvre Cast puis choisis PKTube TV.", 18f)
      line(code.chunked(3).joinToString("  "), 64f, 0xFFA8AFFF.toInt())
      line("Adresse IP : $address", 20f)
      line("Réseau local de confiance uniquement  ·  Retour pour annuler", 15f, 0xFFB5B6C6.toInt())
      root.addView(panel)
    }, request = { message, reply ->
      if (remotePlayer == null && message.optString("action") == "load") {
        root.removeAllViews()
        remotePlayer = RemotePlayer(this, root)
      }
      remotePlayer?.request(message, reply) ?: reply(org.json.JSONObject().put("ok", false))
    }, finish = { paired ->
      showHome()
      if (!paired) Toast.makeText(this, "Association indisponible ou expirée. Vérifie le réseau et réessaie.", Toast.LENGTH_LONG).show()
    })
    phone = receiver
    receiver.start()
  }

  private fun openYouTube() {
    openWebView("YouTube", "https://www.youtube.com/tv")
  }

  private fun openVideocaster() {
    val html = buildString {
      append("<!doctype html><html><head><meta charset=\"utf-8\">")
      append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
      append("<style>")
      append("body{background:#0c0c0e;color:#f4f3f0;font-family:sans-serif;margin:0;padding:48px;}")
      append("h1{font-size:44px;margin:0 0 32px;}")
      append(".grid{display:grid;grid-template-columns:repeat(4,1fr);gap:24px;}")
      append("a{display:flex;align-items:center;justify-content:center;min-height:110px;padding:20px;")
      append("background:#17181c;border:3px solid #303138;border-radius:18px;color:#f4f3f0;")
      append("text-decoration:none;font-size:28px;text-align:center;}")
      append("a:focus{border-color:#818CF8;background:#202127;outline:none;}")
      append("</style></head><body><h1>PK Vidéocaster</h1><div class=\"grid\">")
      for (site in STREAM_SITES) {
        append("<a href=\"").append(site.second).append("\">").append(site.first).append("</a>")
      }
      append("<a href=\"https://www.google.com/\">Google</a>")
      append("</div><script>window.addEventListener('load',function(){document.querySelector('a')?.focus();});</script></body></html>")
    }
    openWebView("PK Vidéocaster", null, html)
  }

  private fun openWebView(title: String, url: String?, html: String? = null) {
    stopReceiving()
    customView?.let { hideFullscreen() }
    web?.let {
      root.removeView(it)
      it.destroy()
    }
    web = null
    root.removeAllViews()
    val webView = WebView(this).apply {
      setBackgroundColor(Color.BLACK)
      isFocusable = true
      isFocusableInTouchMode = true
      settings.javaScriptEnabled = true
      settings.domStorageEnabled = true
      settings.mediaPlaybackRequiresUserGesture = false
      settings.useWideViewPort = true
      settings.loadWithOverviewMode = true
      settings.setSupportZoom(false)
      settings.builtInZoomControls = false
      settings.userAgentString = tvUserAgent
      settings.cacheMode = WebSettings.LOAD_DEFAULT
      // Run before YouTube's own scripts, and only on YouTube origins. Other
      // sites, including Vidéocaster pages, must remain untouched.
      val adblockScript = assets.open("youtube-adblock.js").bufferedReader().use { it.readText() }
      val documentStartSupported = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
      if (documentStartSupported) {
        WebViewCompat.addDocumentStartJavaScript(
          this, adblockScript, setOf("https://youtube.com", "https://*.youtube.com"),
        )
      }
      webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, pageUrl: String?) {
          super.onPageFinished(view, pageUrl)
          val uri = runCatching { android.net.Uri.parse(pageUrl) }.getOrNull()
          val host = uri?.host?.lowercase().orEmpty()
          if (!documentStartSupported && uri?.scheme == "https" &&
            (host == "youtube.com" || host.endsWith(".youtube.com"))) {
            // Late injection cannot intercept requests already made, but still
            // enables filtering of subsequent navigations when supported.
            view.evaluateJavascript(adblockScript, null)
          }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
          val target = request.url
          // Keep the web inside; only genuinely external schemes leave the app.
          if (target.scheme == "http" || target.scheme == "https") return false
          // A TV page may try to bounce into the YouTube app: stay here.
          return true
        }
      }
      webChromeClient = object : WebChromeClient() {
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
          customView?.let { callback.onCustomViewHidden(); return }
          customView = view
          customViewCallback = callback
          root.addView(view, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
          ))
          view.requestFocus()
        }

        override fun onHideCustomView() {
          hideFullscreen()
        }
      }
      setOnKeyListener { _, code, event ->
        if (event.action != KeyEvent.ACTION_DOWN) return@setOnKeyListener false
        when (code) {
          KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
            controlVideo(code)
            true
          }
          else -> false
        }
      }
    }
    root.addView(webView, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT,
      FrameLayout.LayoutParams.MATCH_PARENT,
    ))
    web = webView
    if (html != null) {
      webView.loadDataWithBaseURL("https://pktube.local/", html, "text/html", "utf-8", null)
    } else {
      webView.loadUrl(url ?: "https://www.youtube.com/tv")
    }
    webView.requestFocus()

    val hint = TextView(this).apply {
      text = "$title  ·  Retour : bouton Back de la télécommande"
      setTextColor(0xFFB6B5B9.toInt())
      textSize = 16f
      setPadding(dp(16), dp(10), dp(16), dp(10))
      setBackgroundColor(0xCC0C0C0E.toInt())
    }
    root.addView(hint, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.WRAP_CONTENT,
      FrameLayout.LayoutParams.WRAP_CONTENT,
      Gravity.TOP or Gravity.START,
    ).apply { topMargin = dp(12); marginStart = dp(16) })
    hint.postDelayed({ hint.animate().alpha(0f).setDuration(500).withEndAction { root.removeView(hint) } }, 4000)
  }

  private fun hideFullscreen() {
    customView?.let { root.removeView(it) }
    customView = null
    customViewCallback?.onCustomViewHidden()
    customViewCallback = null
    web?.requestFocus()
  }

  private fun controlVideo(code: Int) {
    val action = when (code) {
      KeyEvent.KEYCODE_MEDIA_PLAY -> "v.play()"
      KeyEvent.KEYCODE_MEDIA_PAUSE -> "v.pause()"
      else -> "v.paused ? v.play() : v.pause()"
    }
    web?.evaluateJavascript(
      "(function(){var v=document.querySelector('video');if(!v)return;" +
        "$action;})()",
      null,
    )
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    when {
      phone != null -> showHome()
      customView != null -> hideFullscreen()
      casting -> showHome()
      web?.canGoBack() == true -> web?.goBack()
      web != null -> showHome()
      else -> super.onBackPressed()
    }
  }

  companion object {
    // The same streaming shortcuts as the phone's PK Vidéocaster home.
    val STREAM_SITES = listOf(
      "CinePulse" to "https://cinepulse.live/",
      "Coflix" to "https://coflix.gold/",
      "FStream" to "https://fstream.info/",
      "FS3" to "https://fs3.site/",
      "Purstream" to "https://purstream.wiki/",
      "Senpai Stream" to "https://senpai-stream.center/",
      "Zagziv" to "https://zagziv.com/",
      "PapaduStream" to "https://papadustreami.quest/",
    )
  }
}
