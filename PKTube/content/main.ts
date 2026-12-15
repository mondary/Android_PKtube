import { intercept } from './intercept'
import { installNoAdWatchLinks } from './no-ad-request'
import { installH264ify } from './h264ify'
import { installClickbaitThumbnails } from './clickbait'
import { injectCSS } from './css'
import { initNouTube } from './noutube'
import { handleMutations, handleVideoPlayer } from './player'
import { emit } from './utils'
import { handleDialogs } from './dialogs'
import { handleMenu } from './menu'
import { pinchToZoom } from './pinch'
import { installBlocklistFilter } from './blocklist'
import { installDislikeCount } from './dislikes'
import { installCommentTranslateButtons } from './translate'
import { interceptClipboard } from './clipboard'
import { installWatchNavigation } from './watch-nav'
import { installFullscreenControls } from './fullscreen-controls'
import { installIOSFullscreen } from './ios-fullscreen'
import { installSystemCaptionStyle } from './captions'
import { installEncodedAuthorNameFix } from './author-names'
import { guardMediaSessionHandlers, installBackgroundGuard } from './background-guard'
import { installSplitView, navigateWatch, setMuted, setNativeMini } from './split-view'
import { installPlayerGestures } from './player-gestures'
import { installPageTheme } from './page-theme'
import { installWatchLaterTab } from './watch-later-tab'
import { installWatchLaterSwipe } from './watch-later-swipe'
import { installGesturesV9 } from './gestures-v9'
import { installFullscreenToolbarV9 } from './fullscreen-toolbar-v9'
import { installCadrageV2 } from './cadrage-v2'
import { installAdSkipFallback } from './ad-skip-fallback'
import { installLike, toggleLike } from './like'
import { installExternalLinks } from './external-links'

// The app tells this page when its fullscreen is allowed: a video left loaded
// behind PK Vidéocaster must not take the screen back when the phone rotates.
function guardPlayerFullscreen() {
  if (!window.isAndroid) return
  const proto = Element.prototype as any
  for (const name of ['requestFullscreen', 'webkitRequestFullscreen']) {
    const original = proto[name]
    if (typeof original !== 'function') continue
    proto[name] = function (this: Element, ...args: unknown[]) {
      if ((window as any).NouTubeAllowFullscreen === false) {
        return Promise.reject(new DOMException('Fullscreen is disabled while PK Vidéocaster is open', 'NotAllowedError'))
      }
      return original.apply(this, args)
    }
  }
}

const guard = (label: string, run: () => void) => {
  try {
    run()
  } catch (error) {
    // One feature failing must not take the rest of the page with it: the
    // settings wrote ytInitialPlayerResponse first on some cached documents,
    // which used to stop every control below from ever installing.
    console.error('NouScript ' + label + ':', error)
  }
}

try {
  if ((window as any).NouTubePreferH264) {
    guard('h264', installH264ify)
  }

  const clickbaitTarget = (window as any).NouTubeClickbaitThumbnail
  if (clickbaitTarget && clickbaitTarget !== 'default') {
    guard('clickbait', () => installClickbaitThumbnails(clickbaitTarget))
  }

  // Before anything of YouTube's runs: it registers the Media Session handlers
  // that carry a headphone or lock screen press while its early scripts run,
  // and the guard has to have wrapped them by then.
  if (window.isAndroid) {
    guard('media session', guardMediaSessionHandlers)
  }

  guard('fullscreen guard', guardPlayerFullscreen)
  window.NouTube = initNouTube()
  guard('external links', installExternalLinks)
  guard('no-ad links', () => {
    if ((window as any).NouTubeNoAdRequests) installNoAdWatchLinks()
  })
  ;(window.NouTube as any).setMuted = setMuted
  ;(window.NouTube as any).setNativeMini = setNativeMini
  ;(window.NouTube as any).navigateWatch = navigateWatch
  ;(window.NouTube as any).toggleLike = toggleLike
  guard('like', installLike)
  guard('clipboard', interceptClipboard)
  guard('watch navigation', installWatchNavigation)
  guard('split view', installSplitView)

  if (!window.electron) {
    guard('intercept', intercept)
  }

  const installPageControls = () => {
    guard('theme', installPageTheme)
    guard('watch later', installWatchLaterTab)
    guard('watch later swipe', installWatchLaterSwipe)
    guard('gestures', installGesturesV9)
    guard('fullscreen toolbar', installFullscreenToolbarV9)
    guard('framing', installCadrageV2)
    guard('ios fullscreen', installIOSFullscreen)
    guard('css', injectCSS)
    guard('captions', installSystemCaptionStyle)
    guard('onload', () => emit('onload'))
    guard('observer', () => {
      void initObserver().catch((error) => console.error('NouScript observer:', error))
    })
  }
  // The controls inject styles into <head>: running as soon as <html> exists
  // was too early, when the head was still empty.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installPageControls, { once: true })
  } else {
    installPageControls()
  }

  // YouTube pauses playback with a "Continue watching?" prompt once _lact goes
  // stale for hours. Refreshing it every minute keeps the session active for
  // the whole background playback, not just the first prompt interval.
  setInterval(() => (window._lact = Date.now()), 60 * 1000)
} catch (e) {
  console.error('NouScript: ', e)
}

async function initObserver() {
  installAdSkipFallback()
  const player = document.querySelector('#movie_player')
  if (player) {
    handleVideoPlayer(player)
  }
  const observer = new MutationObserver((mutations) => {
    // YouTube swaps #movie_player out on its own, so watching only until the
    // first one is found would leave progress unrecorded for the rest of the
    // session. handleVideoPlayer ignores an element it has already bound.
    handleMutations(mutations)
    handleDialogs()
  })
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  })

  handleMenu()
  installBlocklistFilter()
  installDislikeCount()
  installDoubleTapGestures()
  installPlayerGestures()
  installFullscreenControls()
  installCommentTranslateButtons()
  installEncodedAuthorNameFix()
  if (window.isAndroid) {
    installBackgroundGuard()
  }

  pinchToZoom()
}

function installDoubleTapGestures() {
  if (!window.isAndroid) {
    return
  }

  const root = window as Window & typeof globalThis & { __noutubeDoubleTapGesturesInit?: boolean }
  if (root.__noutubeDoubleTapGesturesInit) {
    return
  }
  root.__noutubeDoubleTapGesturesInit = true

  let lastTapAt = 0
  let lastTapX = 0
  let lastTapY = 0
  let multiTouchSequence = false

  // YouTube uses double-tap inside the player to seek ±10s, so never steal it there.
  const isIgnored = (target: Element) =>
    Boolean(
      target.closest(
        'input, textarea, select, button, a, video, audio, [contenteditable="true"], [role="button"],' +
          '#movie_player, .html5-video-player, #player, #player-container-id, ytm-player, ytd-player, #shorts-player',
      ),
    )

  const isFullscreen = () =>
    Boolean(document.fullscreenElement || (document as any).webkitFullscreenElement)

  document.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length > 1) multiTouchSequence = true
    },
    { passive: true, capture: true },
  )

  document.addEventListener(
    'touchend',
    (event) => {
      if (multiTouchSequence) {
        if (event.touches.length === 0) multiTouchSequence = false
        return
      }
      if (event.changedTouches.length !== 1) return
      // In fullscreen the toolbar is hidden anyway and the player owns double-tap seeking.
      if (isFullscreen()) {
        lastTapAt = 0
        return
      }
      const touch = event.changedTouches[0]
      const now = Date.now()
      const dx = touch.clientX - lastTapX
      const dy = touch.clientY - lastTapY
      const isDoubleTap = now - lastTapAt <= 300 && dx * dx + dy * dy <= 48 * 48

      lastTapAt = now
      lastTapX = touch.clientX
      lastTapY = touch.clientY

      if (!isDoubleTap) return
      lastTapAt = 0

      const eventTarget = event.target instanceof Element ? event.target : null
      const target = eventTarget || document.elementFromPoint(touch.clientX, touch.clientY)
      if (!target || isIgnored(target)) return
      const settings = window.NouTube?.getSettings?.()
      if (settings?.doubleTapToToggleHeader) {
        event.preventDefault()
        emit('header-double-tap')
      }
    },
    { passive: false, capture: true },
  )
}
