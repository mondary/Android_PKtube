package expo.modules.noutubeview

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray

/** Plays in the service, so choosing a track never has to open a phone activity. */
internal class NouCarPlayback(
  context: Context,
  private val progress: (playing: Boolean, position: Long, duration: Long, liked: Boolean) -> Unit,
  private val ended: () -> Unit,
  private val failed: () -> Unit,
) {
  private val view = context.createCarWebView(autoplay = true)
  private val handler = Handler(Looper.getMainLooper())
  private var generation = 0
  private var wantsPlayback = true
  private var started = false
  private var endReported = false
  private var videoId = ""
  private val startTimeout = Runnable { failed() }
  private val tick = Runnable { poll() }

  init {
    view.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        request.isForMainFrame && (request.url.scheme != "https" ||
          request.url.host !in setOf("m.youtube.com", "www.youtube.com"))
    }
  }

  fun load(id: String) {
    generation++
    handler.removeCallbacksAndMessages(null)
    wantsPlayback = true
    started = false
    endReported = false
    videoId = id
    view.loadUrl("$CAR_YOUTUBE/watch?v=$id&autoplay=1")
    handler.postDelayed(startTimeout, 30_000L)
    handler.postDelayed(tick, 750L)
  }

  fun play() {
    wantsPlayback = true
    if (!started) {
      handler.removeCallbacks(startTimeout)
      handler.postDelayed(startTimeout, 30_000L)
    }
    videoCommand("video.play().catch(() => {})")
  }

  fun pause() {
    wantsPlayback = false
    handler.removeCallbacks(startTimeout)
    videoCommand("video.pause()")
  }

  fun seekTo(seconds: Long) = videoCommand("video.currentTime = $seconds")
  fun seekBy(seconds: Long) = videoCommand("video.currentTime = Math.max(0, video.currentTime + $seconds)")
  fun setRate(rate: Double) = videoCommand("video.playbackRate = $rate")

  /* The car has no like button of its own: the page's is clicked from here and
   * the state it reports back is what the session draws. The selector list
   * follows YouTube's renames, and aria-pressed is the state the site keeps. */
  fun toggleLike(onResult: (Boolean) -> Unit) {
    view.evaluateJavascript(
      """
        (() => {
          const selectors = ['like-button-view-model button', 'ytm-like-button-renderer button',
            '#like-button button', 'segmented-like-dislike-button-view-model button'];
          const find = () => {
            for (const selector of selectors) {
              const button = document.querySelector(selector);
              if (button) return button;
            }
            return null;
          };
          const state = (button) => {
            if (!button) return false;
            const label = (button.getAttribute('aria-label') || '').toLowerCase();
            return button.getAttribute('aria-pressed') === 'true' ||
              label.includes('unlike') || label.includes("n'aime") || label.includes('n’aime');
          };
          const button = find();
          if (!button) return null;
          const before = state(button);
          button.click();
          return !before;
        })()
      """.trimIndent(),
    ) { json ->
      when (json?.trim('"')) {
        "true" -> onResult(true)
        "false" -> onResult(false)
      }
    }
  }

  private fun videoCommand(command: String) {
    view.evaluateJavascript("(() => { const video = document.querySelector('#movie_player video, video'); if (video) { $command; } })()", null)
  }

  private fun poll() {
    val request = generation
    view.evaluateJavascript(
      """
        (() => {
          const video = document.querySelector('#movie_player video, video');
          if (!video || !video.currentSrc) return null;
          if (!$wantsPlayback || new URL(location.href).searchParams.get('v') !== '$videoId') video.pause();
          else if (video.paused && !video.ended && !$started) video.play().catch(() => {});
          // Android Auto offers no mute button: a video YouTube itself muted
          // (a pre-roll it could not start with sound, a restored silent
          // session) would keep its position moving with nothing coming out.
          // The player keeps a mute state of its own above the element, so it
          // is the player that has to be told, not only the <video>.
          if ($wantsPlayback) {
            if (video.muted) video.muted = false;
            if (video.volume < 1) video.volume = 1;
            const player = document.querySelector('#movie_player');
            try {
              if (player && typeof player.isMuted === 'function' && player.isMuted()) {
                player.unMute?.();
              }
              if (player && typeof player.getVolume === 'function' && player.getVolume() < 100) {
                player.setVolume?.(100);
              }
            } catch (error) { /* an older player without the volume API */ }
          }
          return [!video.paused && !video.ended, Math.floor(video.currentTime),
            Number.isFinite(video.duration) ? Math.floor(video.duration) : 0,
            video.ended,
            (() => {
              const selectors = ['like-button-view-model button', 'ytm-like-button-renderer button',
                '#like-button button', 'segmented-like-dislike-button-view-model button'];
              for (const selector of selectors) {
                const button = document.querySelector(selector);
                if (!button) continue;
                const label = (button.getAttribute('aria-label') || '').toLowerCase();
                return button.getAttribute('aria-pressed') === 'true' ||
                  label.includes('unlike') || label.includes("n'aime") || label.includes('n’aime');
              }
              return false;
            })()];
        })()
      """.trimIndent(),
    ) { json ->
      if (request != generation) return@evaluateJavascript
      val state = runCatching { JSONArray(json) }.getOrNull()
      if (state != null) {
        val playing = state.optBoolean(0)
        if (playing && !started) {
          started = true
          handler.removeCallbacks(startTimeout)
        }
        if (started || !wantsPlayback) {
          progress(playing, state.optLong(1), state.optLong(2), state.optBoolean(4))
        }
        if (state.optBoolean(3) && !endReported) {
          endReported = true
          ended()
        }
      }
      handler.postDelayed(tick, 1_000L)
    }
  }

  fun close() {
    generation++
    handler.removeCallbacksAndMessages(null)
    view.stopLoading()
    view.destroy()
  }
}
