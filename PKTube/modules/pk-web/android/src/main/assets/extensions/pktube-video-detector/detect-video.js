(() => {
  // GeckoView only accepts native app identifiers matching /^\w+(\.\w+)*$/, so no hyphens.
  const NATIVE_APP = 'pktube_video_detector'
  const nativeUrl = (value) => /^https?:\/\//i.test(value || '')

  const isYouTube = (value) => {
    try {
      const host = new URL(value).hostname.toLowerCase()
      return (
        host === 'youtu.be' ||
        host === 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host === 'youtube-nocookie.com' ||
        host.endsWith('.youtube-nocookie.com')
      )
    } catch {
      return false
    }
  }

  const isYouTubeVideoPage = () => {
    try {
      const current = new URL(location.href)
      return (
        isYouTube(current.href) &&
        (current.hostname === 'youtu.be' ||
          /^\/(watch|shorts|live)(\/|$)/.test(current.pathname))
      )
    } catch {
      return false
    }
  }

  // What the native player opens on its own: HLS and DASH manifests, then whole files.
  const STREAM_URL = /\.(m3u8|mpd|mp4|m4v|webm|mov|mkv|flv|avi|m4a|mp3|aac|ogg|opus|wav)(?:[?#]|$)/i
  // Byte ranges and numbered pieces are parts of a stream, not streams of their own.
  const SEGMENT_URL = /[?&](bytestart|byteend|range)=|\/(?:init|seg|segment|chunk)[-_]?\d*\./i
  const MAX_STREAMS = 40
  // Ports are heavier than plain URL reports: a social feed can hold many videos.
  const MAX_PLAYERS = 12

  const sent = new Set()
  const report = (url, explicit = false) => {
    if (!nativeUrl(url) || sent.has(url) || sent.size >= MAX_STREAMS) return
    if ((!explicit && !STREAM_URL.test(url)) || SEGMENT_URL.test(url)) return
    sent.add(url)
    try {
      const pending = browser.runtime.sendNativeMessage(NATIVE_APP, JSON.stringify({
        type: 'pktube-video',
        url,
        title: document.title || '',
        // The frame that carries the stream is the referer the site expects,
        // and its cookies/user agent are what its player would have sent.
        pageUrl: location.href,
        cookies: (document.cookie || '').slice(0, 4096),
        userAgent: navigator.userAgent,
      }))
      // A send that is refused is attempted again on a later page change.
      if (pending && typeof pending.catch === 'function') pending.catch(() => sent.delete(url))
    } catch {
      sent.delete(url)
    }
  }

  // Each port belongs to one element, including videos backed by a blob or
  // MediaSource. Playback stays in its original frame and login session.
  const players = new Map()
  let fullscreenPlayer
  let fullscreenBackground
  const syncFullscreenPlayer = () => {
    const element = document.fullscreenElement
    // A site may paint the letterbox area with its normal (often white) background.
    if (fullscreenBackground?.element !== element) {
      if (fullscreenBackground) {
        const { element, color, priority } = fullscreenBackground
        if (color) element.style.setProperty('background-color', color, priority)
        else element.style.removeProperty('background-color')
      }
      fullscreenBackground = element?.style ? {
        element,
        color: element.style.getPropertyValue('background-color'),
        priority: element.style.getPropertyPriority('background-color'),
      } : undefined
      fullscreenBackground?.element.style.setProperty('background-color', 'black', 'important')
    }
    // A cross-origin iframe reports its own video. The parent only sees the iframe.
    const candidates = [...players.keys()].filter(video => element?.contains(video) && video.isConnected)
    const next = candidates.find(video => !video.paused) || candidates[0]
    if (fullscreenPlayer === next) return
    players.get(fullscreenPlayer)?.postMessage(JSON.stringify({ kind: 'fullscreen-exit' }))
    fullscreenPlayer = next
    if (next) players.get(next).postMessage(JSON.stringify({ kind: 'fullscreen' }))
  }
  document.addEventListener('fullscreenchange', syncFullscreenPlayer)
  const attach = (video) => {
    if (players.has(video) || players.size >= MAX_PLAYERS || !(video.currentSrc || video.src || video.srcObject)) return
    try {
      const port = browser.runtime.connectNative(NATIVE_APP)
      players.set(video, port)
      // Only a player PKTube opened, or the one the page put in fullscreen,
      // sends its position continuously: a feed can hold a dozen playing
      // videos and every report redraws the app's media bar.
      let wanted = false
      let lastState = 0
      let originalFit
      let resumeAfterHandoff = false
      const focused = () => wanted || fullscreenPlayer === video
      const restoreFit = () => {
        if (!originalFit) return
        const [value, priority] = originalFit
        if (value) video.style.setProperty('object-fit', value, priority)
        else video.style.removeProperty('object-fit')
        originalFit = undefined
      }
      const sendState = (force = false) => {
        if (!video.isConnected) return
        // A paused video nobody watches has nothing to say; a playing one
        // still reports its play/pause changes, but no continuous position.
        if (!focused() && video.paused) return
        const now = Date.now()
        if (!force && now - lastState < 450) return
        lastState = now
        try {
          const state = {
            kind: 'state',
            current: video.currentTime || 0,
            duration: Number.isFinite(video.duration) ? video.duration : 0,
            buffered: Array.from({ length: video.buffered.length }, (_, i) => [
              video.buffered.start(i), video.buffered.end(i),
            ]),
            paused: video.paused,
            rate: video.playbackRate,
            volume: video.muted ? 0 : video.volume,
          }
          // Where the picture sits on the page and its own shape, for the
          // corner player. Reading the box forces a layout, so only the
          // player actually being watched pays for it.
          if (focused()) {
            const box = video.getBoundingClientRect()
            state.rect = [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)]
            state.pixels = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 0
          }
          // A frame reports its position inside itself, so it also says
          // whether it is the top document. This is cheap and the corner
          // player needs it even before PKTube attaches its controls.
          state.top = window.top === window
          port.postMessage(JSON.stringify(state))
        } catch { /* the port is closing */ }
      }
      // A background video only needs its events; the heartbeat is for the
      // player PKTube is actually showing.
      const timer = setInterval(() => { if (focused()) sendState() }, 500)
      const stateEvents = ['play', 'pause', 'seeked', 'durationchange', 'progress', 'ended', 'ratechange', 'volumechange']
      const onStateChange = (event) => {
        // Buffering progress fires constantly on a busy feed.
        if (!focused() && event.type === 'progress') return
        sendState(true)
      }
      for (const name of stateEvents) {
        video.addEventListener(name, onStateChange)
      }
      // On the page's own player, holding the picture temporarily runs it at
      // 2× and release restores the rate that was active before the hold.
      let holdTimer
      let holdRate = 1
      let holdActive = false
      let holdX = 0
      let holdY = 0
      let suppressClickUntil = 0
      const restoreHoldRate = () => {
        if (holdTimer) clearTimeout(holdTimer)
        holdTimer = undefined
        if (holdActive && holdRate !== 2) video.playbackRate = holdRate
        holdActive = false
      }
      const onHoldStart = (event) => {
        if (!(video instanceof HTMLVideoElement) || event.touches.length !== 1 || video.paused || video.ended) return
        const path = event.composedPath()
        if (path.some(node => node instanceof Element && node.matches('button,a,input,select,textarea,[role="button"]'))) return
        holdX = event.touches[0].clientX
        holdY = event.touches[0].clientY
        holdRate = video.playbackRate > 0 ? video.playbackRate : 1
        holdTimer = setTimeout(() => {
          holdTimer = undefined
          if (!video.isConnected || video.paused || video.ended) return
          holdActive = true
          if (holdRate !== 2) video.playbackRate = 2
          bindActiveHold()
        }, 450)
      }
      let activeBound = false
      const bindActiveHold = () => {
        if (activeBound) return
        activeBound = true
        // Non-passive only once the finger has been held: this lets the hold
        // swallow the page's scroll without slowing every normal swipe.
        video.addEventListener('touchmove', onHoldMoveActive, { capture: true, passive: false })
        video.addEventListener('touchend', onHoldEndActive, { capture: true, passive: false })
        video.addEventListener('touchcancel', onHoldEndActive, { capture: true, passive: false })
      }
      const unbindActiveHold = () => {
        if (!activeBound) return
        activeBound = false
        video.removeEventListener('touchmove', onHoldMoveActive, true)
        video.removeEventListener('touchend', onHoldEndActive, true)
        video.removeEventListener('touchcancel', onHoldEndActive, true)
      }
      const onHoldMoveActive = (event) => {
        if (!holdActive) return
        if (event.cancelable) event.preventDefault()
        event.stopImmediatePropagation()
      }
      const onHoldEndActive = (event) => {
        if (!holdActive) return
        if (event.cancelable) event.preventDefault()
        event.stopImmediatePropagation()
        suppressClickUntil = Date.now() + 350
        restoreHoldRate()
        unbindActiveHold()
      }
      const onHoldMove = (event) => {
        if (!holdTimer) return
        if (event.touches.length !== 1) {
          restoreHoldRate()
          return
        }
        const touch = event.touches[0]
        if (Math.hypot(touch.clientX - holdX, touch.clientY - holdY) > 12) restoreHoldRate()
      }
      const onHoldEnd = () => {
        // The active (non-passive) listener does the real work during a hold.
        if (holdActive) return
        restoreHoldRate()
      }
      const onHoldClick = (event) => {
        if (!suppressClickUntil || Date.now() > suppressClickUntil) return
        suppressClickUntil = 0
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      const onHoldContextMenu = (event) => {
        if (!holdActive) return
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      // The passive listeners are harmless for scrolling; the non-passive
      // ones are added only after a 450 ms hold (see bindActiveHold).
      let holdBound = false
      const bindHold = () => {
        if (holdBound) return
        holdBound = true
        video.addEventListener('touchstart', onHoldStart, { capture: true, passive: true })
        video.addEventListener('touchmove', onHoldMove, { capture: true, passive: true })
        video.addEventListener('touchend', onHoldEnd, { capture: true, passive: true })
        video.addEventListener('touchcancel', onHoldEnd, { capture: true, passive: true })
        video.addEventListener('click', onHoldClick, true)
        video.addEventListener('contextmenu', onHoldContextMenu, true)
        video.addEventListener('pause', restoreHoldRate)
        video.addEventListener('ended', restoreHoldRate)
      }
      const unbindHold = () => {
        if (!holdBound) return
        holdBound = false
        unbindActiveHold()
        video.removeEventListener('touchstart', onHoldStart, true)
        video.removeEventListener('touchmove', onHoldMove, true)
        video.removeEventListener('touchend', onHoldEnd, true)
        video.removeEventListener('touchcancel', onHoldEnd, true)
        video.removeEventListener('click', onHoldClick, true)
        video.removeEventListener('contextmenu', onHoldContextMenu, true)
        video.removeEventListener('pause', restoreHoldRate)
        video.removeEventListener('ended', restoreHoldRate)
        restoreHoldRate()
      }
      // Playing or not reaches the app for every media element, attached or
      // not: a background tab that sounds must stay identifiable.
      const audibleEvents = ['play', 'pause', 'ended']
      const onAudible = () => {
        try {
          // One sound per page: a video that starts takes over from the others.
          if (!video.paused) {
            for (const other of document.querySelectorAll('video, audio')) {
              if (other !== video) other.pause()
            }
          }
          port.postMessage(JSON.stringify({
            kind: 'audible',
            playing: !video.paused,
            muted: video.muted || video.volume === 0,
          }))
        } catch { /* the port is closing */ }
      }
      for (const name of audibleEvents) {
        video.addEventListener(name, onAudible)
      }
      port.onDisconnect.addListener(() => {
        clearInterval(timer)
        for (const name of stateEvents) video.removeEventListener(name, onStateChange)
        for (const name of audibleEvents) video.removeEventListener(name, onAudible)
        unbindHold()
        restoreFit()
        players.delete(video)
      })
      port.onMessage.addListener(({ action, value }) => {
        if (action === 'open' || action === 'attach') {
          wanted = true
          if (action === 'open') {
            if (!document.fullscreenElement) video.scrollIntoView({ block: 'center' })
            if (video.paused) video.play().catch(() => {})
          }
          sendState(true)
        }
        if (action === 'release') {
          wanted = false
          restoreFit()
        }
        if (action === 'handoff') {
          resumeAfterHandoff ||= !video.paused
          video.pause()
        }
        if (action === 'return') {
          if (resumeAfterHandoff) video.play().catch(() => {})
        }
        if (action === 'return' || action === 'finish-handoff') {
          resumeAfterHandoff = false
        }
        if (action === 'resize') {
          originalFit ??= [video.style.getPropertyValue('object-fit'), video.style.getPropertyPriority('object-fit')]
          video.style.setProperty('object-fit', ['contain', 'cover', 'fill'][value] || 'contain', 'important')
        }
        if (action === 'pause') video.pause()
        if (action === 'play') video.play().catch(() => {})
        if (action === 'start') {
          // A page that waits for a press on its own button refuses play():
          // fall back to the control the page put in front of the film.
          const attempt = video.play()
          if (attempt && typeof attempt.catch === 'function') {
            attempt.catch(() => {
              const controls = document.querySelectorAll('button,[role="button"],a')
              const label = (element) => `${element.getAttribute('aria-label') || ''} ${element.getAttribute('title') || ''}`.trim()
              const play = Array.from(controls).find((element) => /^(play|lire|lecture|démarrer|start)$/i.test(label(element)))
              if (play && play.isConnected) play.click()
              else video.click()
            })
          }
        }
        if (action === 'seek') {
          const duration = Number.isFinite(video.duration) ? video.duration : 0
          video.currentTime = Math.min(Math.max(0, value), duration || value)
          sendState(true)
        }
        // A relative jump: the notification's ±10 s and the headset's rewind.
        if (action === 'seekby') {
          const duration = Number.isFinite(video.duration) ? video.duration : 0
          video.currentTime = Math.min(Math.max(0, (video.currentTime || 0) + value), duration || Infinity)
          sendState(true)
        }
        // Previous and next belong to the page. A site that registers a Media
        // Session handler is the only one that can change episode, and the
        // browser gives no way to call that handler from outside: the best
        // honest fallback is the page's own previous/next control, which many
        // players expose as a labelled button. Nothing is pressed blindly.
        if (action === 'previoustrack' || action === 'nexttrack') {
          const word = action === 'nexttrack' ? /^(next|suivant|following|episode suivant)\b/i : /^(previous|prev|précédent|precedent|episode precedent)\b/i
          const controls = document.querySelectorAll('button,[role="button"],a')
          const label = (element) => `${element.getAttribute('aria-label') || ''} ${element.getAttribute('title') || ''} ${element.textContent || ''}`.trim()
          const match = Array.from(controls).find((element) => word.test(label(element)) && element.getClientRects().length > 0)
          if (match) match.click()
        }
        if (action === 'speed') video.playbackRate = value
        if (action === 'volume') {
          video.muted = value === 0
          video.volume = value
        }
      })
      port.postMessage(JSON.stringify({
        kind: 'title',
        title: video.getAttribute('aria-label') || video.title || document.title || location.hostname,
      }))
      // One state as soon as the port exists: a video that started playing
      // before the scan attached it would otherwise never reach the app.
      sendState(true)
      // The hold gesture belongs to the page's player, whether or not PKTube
      // has attached its own controls.
      bindHold()
    } catch { /* The next scan retries when the native delegate is ready. */ }
  }
  const scan = () => {
    for (const [video, port] of players) {
      if (!video.isConnected) {
        players.delete(video)
        port.disconnect()
      }
    }
    const videos = Array.from(document.querySelectorAll('video, audio'))
    if (isYouTubeVideoPage() && videos.length > 0) report(location.href, true)
    for (const video of videos) {
      attach(video)
      report(video.currentSrc, true)
      report(video.src, true)
      for (const source of video.querySelectorAll('source[src]')) report(source.src, true)
    }
    syncFullscreenPlayer()
    for (const frame of document.querySelectorAll('iframe[src]')) {
      if (isYouTube(frame.src) && /\/embed\/[^/?#]+/.test(frame.src)) report(frame.src, true)
    }
    // No anchor sweep: a full-document query on every feed mutation is what
    // made scrolling stutter; the performance observer covers real loads.
  }

  // Busy pages change their markup hundreds of times a second; one scan per
  // pause is enough. A hidden page has nothing to detect.
  let scheduled = false
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    setTimeout(() => {
      scheduled = false
      if (document.visibilityState === 'hidden') return
      scan()
    }, 700)
  }

  new MutationObserver(schedule).observe(document.documentElement || document, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['src', 'href'],
  })
  document.addEventListener('visibilitychange', schedule)
  document.addEventListener('loadedmetadata', schedule, true)
  document.addEventListener('playing', schedule, true)
  document.addEventListener('durationchange', schedule, true)
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) report(entry.name)
    }).observe({ type: 'resource', buffered: true })
  } catch {
    // Without the resource timing observer, the page scans still report what the page loads.
  }
  scan()
})()
