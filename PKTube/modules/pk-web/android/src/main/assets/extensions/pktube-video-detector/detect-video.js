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
    leaveFraming(fullscreenPlayer)
    fullscreenPlayer = next
    if (next) {
      players.get(next).postMessage(JSON.stringify({ kind: 'fullscreen' }))
      enterFraming(next)
    } else {
      unbindGestures()
    }
  }
  document.addEventListener('fullscreenchange', syncFullscreenPlayer)

  // Two gestures on the player the page put in fullscreen, the YouTube player's
  // (content/gestures-v9.ts): a pinch resizes the picture between whole and
  // filling the screen, a sideways drag changes the speed. The listeners sit on
  // the document, so they see the picture through the overlays sites put on it.
  const framings = new WeakMap()
  const SWIPE_START_PX = 7
  const SPEED_START_PX = 24
  const SPEED_RANGE_PX = 480
  const CONTROL_SELECTOR = 'button,a,input,select,textarea,[role="button"],[role="slider"],[contenteditable="true"]'
  const HUD_ID = 'pk-gesture-hud'
  // The YouTube player's square gauge (content/gestures-v9.ts).
  const HUD_CSS = `
#pk-gesture-hud{position:absolute!important;z-index:2147483647!important;pointer-events:none!important;
  display:flex!important;align-items:center!important;margin:0!important;border:0!important;box-shadow:none!important;
  color:#fff!important;font-family:Arial,Helvetica,sans-serif!important;font-style:normal!important;font-weight:400!important;
  line-height:normal!important;letter-spacing:0!important;text-transform:none!important;white-space:nowrap!important;
  visibility:hidden!important;opacity:0!important;top:50%!important;left:50%!important;transform:translate(-50%,-50%)!important;
  gap:20px!important;padding:18px 26px!important;border-radius:18px!important;background:rgba(0,0,0,.8)!important}
#pk-gesture-hud.ng-show{visibility:visible!important;opacity:1!important}
#pk-gesture-hud .ng-percent{flex:0 0 auto!important;font-size:24px!important;font-weight:700!important;
  line-height:28px!important;padding:0 18px!important}
#pk-gesture-hud .ng-rail{position:relative!important;width:6px!important;height:110px!important;
  border-radius:4px!important;background:rgba(255,255,255,.35)!important;overflow:hidden!important}
#pk-gesture-hud .ng-fill{position:absolute!important;left:0!important;right:0!important;bottom:0!important;
  background:rgba(255,255,255,.98)!important}
`
  let pinch
  let speedDrag
  let suppressClickUntil = 0
  let hud
  let hudTimer
  let gesturesBound = false
  // Where the first finger went down: the pinch starts with the second one.
  let primary
  // A second finger anywhere cancels a pending hold-to-2×: a pinch is never a speed change.
  const holdStoppers = new Set()
  let multiTouch = false
  const cancelMultiTouchHold = () => {
    multiTouch = true
    for (const stop of holdStoppers) stop()
  }
  document.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1) cancelMultiTouchHold()
  }, { capture: true, passive: true })
  for (const type of ['touchend', 'touchcancel']) {
    document.addEventListener(type, (event) => {
      if (!event.touches.length) {
        multiTouch = false
        primary = undefined
      }
    }, { capture: true, passive: true })
  }

  const fullscreenVideo = () => (fullscreenPlayer?.isConnected ? fullscreenPlayer : null)
  // A control the size of the whole picture (a paused player's play overlay) is
  // the picture: the player is happy to have it back on a pinch. In media
  // fullscreen the browser shows the video above the page, so the DOM's own hit
  // testing points at the page underneath: what the touch landed on wins.
  const onPicture = (touch, event) => {
    const root = document.fullscreenElement
    if (!root) return false
    const landed = event?.target instanceof Element ? event.target : null
    const node = landed && root.contains(landed) ? landed : document.elementFromPoint(touch.clientX, touch.clientY)
    if (!(node instanceof Element) || !root.contains(node) || node.id === HUD_ID) return false
    if (node.closest(CONTROL_SELECTOR)) {
      const box = node.getBoundingClientRect()
      const screen = root.getBoundingClientRect()
      return box.width >= screen.width * 0.35 && box.height >= screen.height * 0.35
    }
    return true
  }
  const spanOf = (event) => Math.hypot(
    event.touches[0].clientX - event.touches[1].clientX,
    event.touches[0].clientY - event.touches[1].clientY,
  )
  // 0 shows the whole picture, 100 fills the screen; in between it grows from one to the other.
  const restoreZoom = (video) => {
    const framing = framings.get(video)
    if (!framing) return
    for (const [element, property, value, priority] of framing.saved.reverse()) {
      if (value) element.style.setProperty(property, value, priority)
      else element.style.removeProperty(property)
    }
    framing.saved = []
  }
  const setZoom = (video, level) => {
    const framing = framings.get(video)
    if (!framing) return
    framing.zoom = Math.max(0, Math.min(100, level))
    if (framing.zoom === 0) {
      restoreZoom(video)
      return
    }
    const root = document.fullscreenElement
    // Once: the picture is laid out whole, free to grow past its box up to the fullscreen one.
    if (!framing.saved.length) {
      const remember = (element, property) => framing.saved.push([
        element, property, element.style.getPropertyValue(property), element.style.getPropertyPriority(property),
      ])
      for (const property of ['object-fit', 'scale', 'transform-origin']) remember(video, property)
      video.style.setProperty('object-fit', 'contain', 'important')
      video.style.setProperty('transform-origin', 'center center', 'important')
      for (let parent = video.parentElement; parent && parent !== root; parent = parent.parentElement) {
        remember(parent, 'overflow')
        parent.style.setProperty('overflow', 'visible', 'important')
      }
    }
    // The box the picture has to fill: the screen when the browser shows the
    // video itself fullscreen, its place in the page otherwise.
    const fullscreenVideo = document.fullscreenElement === video
    const box = fullscreenVideo
      ? { width: window.innerWidth, height: window.innerHeight }
      : video.getBoundingClientRect()
    if (!(box.width > 0 && box.height > 0 && video.videoWidth > 0 && video.videoHeight > 0)) return
    // The picture's shape next to its box's: how far showing it whole is from filling the screen.
    const shape = (video.videoWidth / video.videoHeight) / (box.width / box.height)
    video.style.setProperty('scale', String(1 + (Math.max(shape, 1 / shape) - 1) * framing.zoom / 100), 'important')
  }
  const rateLabel = (rate) => {
    const french = (document.documentElement.lang || navigator.language || '').toLowerCase().startsWith('fr')
    return `${String(rate).replace('.', french ? ',' : '.')}×`
  }
  const showReadout = (value, level) => {
    // The gauge sits over the picture even when the fullscreen element is the
    // video itself: a video renders no children.
    const root = document.fullscreenElement && (document.body || document.documentElement)
    if (!root) return
    if (!hud || hud.parentElement !== root) {
      hud?.remove()
      if (!document.getElementById(HUD_ID + '-css')) {
        const style = document.createElement('style')
        style.id = HUD_ID + '-css'
        style.textContent = HUD_CSS
        ;(document.head || document.documentElement).appendChild(style)
      }
      hud = document.createElement('div')
      hud.id = HUD_ID
      const percent = document.createElement('div')
      percent.className = 'ng-percent'
      const rail = document.createElement('div')
      rail.className = 'ng-rail'
      const fill = document.createElement('div')
      fill.className = 'ng-fill'
      rail.appendChild(fill)
      hud.append(percent, rail)
      root.appendChild(hud)
    }
    hud.className = 'ng-show'
    hud.firstElementChild.textContent = value
    hud.querySelector('.ng-fill').style.height = `${Math.max(0, Math.min(100, level))}%`
    clearTimeout(hudTimer)
    hudTimer = setTimeout(() => hud?.classList.remove('ng-show'), 1000)
  }
  // The browser hands the page pointer events alongside the touches: while a
  // pinch or a speed drag is PKTube's, the player must see none of them, or it
  // acts on the gesture itself (a site may leave fullscreen when it sees a pinch).
  const beginPinch = (video, span) => {
    const framing = framings.get(video)
    const rate = speedDrag?.video === video ? speedDrag.from : video.playbackRate
    speedDrag = undefined
    pinch = { video, span, rate, level: framing?.zoom > 0 ? framing.zoom : framing?.mode === 1 ? 100 : 0 }
    keepPinchSpeed()
  }
  const keepPinchSpeed = (event) => {
    if (!pinch || (event && event.target !== pinch.video) || pinch.video.playbackRate === pinch.rate) return
    pinch.video.playbackRate = pinch.rate
    event?.stopImmediatePropagation()
  }
  document.addEventListener('ratechange', keepPinchSpeed, true)
  const onPointerGesture = (event) => {
    if (event.pointerType !== 'touch') return
    const secondFinger = event.type === 'pointerdown' && !event.isPrimary
    if (secondFinger && primary) {
      for (const stop of holdStoppers) stop()
    }
    if (pinch || (speedDrag?.active && !secondFinger)) {
      event.stopImmediatePropagation()
      return
    }
    if (event.type !== 'pointerdown') return
    if (event.isPrimary) {
      primary = { x: event.clientX, y: event.clientY }
      return
    }
    const video = fullscreenVideo()
    if (!video || !primary || !onPicture(primary, event) || !onPicture(event, event)) return
    beginPinch(video, Math.hypot(event.clientX - primary.x, event.clientY - primary.y))
    event.stopImmediatePropagation()
  }
  const onGestureStart = (event) => {
    const video = fullscreenVideo()
    if (!video || !document.fullscreenElement) return
    const touches = event.touches
    if (pinch) {
      event.stopImmediatePropagation()
      return
    }
    if (touches.length === 2) {
      if (!onPicture(touches[1], event)) return
      beginPinch(video, spanOf(event))
      event.stopImmediatePropagation()
      return
    }
    speedDrag = undefined
    if (touches.length !== 1 || multiTouch || !onPicture(touches[0], event)) return
    const rate = video.playbackRate > 0 ? video.playbackRate : 1
    speedDrag = {
      video, id: touches[0].identifier, x: touches[0].clientX, y: touches[0].clientY, active: false, from: rate,
    }
  }
  const onGestureMove = (event) => {
    const video = fullscreenVideo()
    if (pinch) {
      // Until both fingers lift, the touches stay PKTube's: the page never sees half a pinch.
      if (event.cancelable) event.preventDefault()
      event.stopImmediatePropagation()
      keepPinchSpeed()
      if (pinch.video !== video || event.touches.length < 2 || !(pinch.span > 0)) return
      // Doubling the distance between the fingers crosses the whole range, halving it too.
      // Measured from the last position: at an end, reversing moves the picture back at once.
      const span = spanOf(event)
      pinch.level = Math.max(0, Math.min(100, pinch.level + 100 * Math.log2(span / pinch.span)))
      pinch.span = span
      setZoom(video, pinch.level)
      showReadout(`${Math.round(pinch.level)}%`, pinch.level)
      return
    }
    if (!speedDrag || speedDrag.video !== video) return
    if (multiTouch || event.touches.length !== 1) {
      speedDrag = undefined
      return
    }
    const touch = Array.from(event.touches).find(item => item.identifier === speedDrag.id)
    if (!touch) {
      speedDrag = undefined
      return
    }
    const dx = touch.clientX - speedDrag.x
    const dy = touch.clientY - speedDrag.y
    if (!speedDrag.active) {
      // Up or down is the page's, not a speed change.
      if (Math.abs(dy) >= SWIPE_START_PX && Math.abs(dy) >= Math.abs(dx) * 1.2) {
        speedDrag = undefined
        return
      }
      if (Math.abs(dx) < SPEED_START_PX || Math.abs(dx) <= Math.abs(dy) * 1.2) return
      speedDrag.active = true
      framings.get(video)?.cancelHold()
    }
    if (event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
    const travel = Math.sign(dx) * Math.max(0, Math.abs(dx) - SPEED_START_PX)
    const rate = Math.max(1, Math.min(2, Math.round((speedDrag.from + travel / SPEED_RANGE_PX) * 100) / 100))
    if (video.playbackRate !== rate) video.playbackRate = rate
    showReadout(rateLabel(rate), Math.round((rate - 1) * 100))
  }
  const onGestureEnd = (event) => {
    if (pinch) {
      if (event.cancelable) event.preventDefault()
      event.stopImmediatePropagation()
      if (event.touches.length) return
      keepPinchSpeed()
      const { video } = pinch
      pinch = undefined
      suppressClickUntil = Date.now() + 350
      // A pinch that reached an end of the range ends in the app's own display
      // mode, whole or filling the screen, and the app follows it.
      const framing = framings.get(video)
      if (!framing) return
      if (framing.zoom === 0 || framing.zoom === 100) {
        const fit = framing.zoom === 100 ? 1 : 0
        const follows = framing.mode !== fit
        framing.show(fit)
        if (follows) framing.report(fit)
      } else if (framing.mode !== 0) {
        // In between, the picture is shown whole and grown from there.
        framing.mode = 0
        framing.report(0)
      }
      return
    }
    if (!speedDrag?.active) return
    speedDrag = undefined
    if (event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
    suppressClickUntil = Date.now() + 350
  }
  const enterFraming = (video) => {
    const framing = framings.get(video)
    if (!framing) return
    // A pinch on the picture must not zoom the page.
    framing.touchAction = [video.style.getPropertyValue('touch-action'), video.style.getPropertyPriority('touch-action')]
    video.style.setProperty('touch-action', 'none', 'important')
    if (gesturesBound) return
    // Non-passive only while a player is in fullscreen: this lets a pinch stop
    // the page's own zoom without slowing every scroll of every page.
    gesturesBound = true
    document.addEventListener('touchmove', onGestureMove, { capture: true, passive: false })
    document.addEventListener('touchend', onGestureEnd, { capture: true, passive: false })
    document.addEventListener('touchcancel', onGestureEnd, { capture: true, passive: false })
  }
  const unbindGestures = () => {
    if (!gesturesBound) return
    gesturesBound = false
    document.removeEventListener('touchmove', onGestureMove, true)
    document.removeEventListener('touchend', onGestureEnd, true)
    document.removeEventListener('touchcancel', onGestureEnd, true)
  }
  const leaveFraming = (video) => {
    if (!video) return
    const framing = framings.get(video)
    setZoom(video, 0)
    // Leaving fullscreen hands the picture back in its display mode.
    if (framing?.mode !== undefined) framing.show(framing.mode)
    if (framing?.touchAction) {
      const [value, priority] = framing.touchAction
      if (value) video.style.setProperty('touch-action', value, priority)
      else video.style.removeProperty('touch-action')
      framing.touchAction = undefined
    }
    pinch = undefined
    speedDrag = undefined
    hud?.remove()
    hud = undefined
    clearTimeout(hudTimer)
  }
  // A gesture's release must not click the page's player.
  document.addEventListener('click', (event) => {
    if (!suppressClickUntil || Date.now() > suppressClickUntil) return
    suppressClickUntil = 0
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
  document.addEventListener('touchstart', onGestureStart, { capture: true, passive: true })
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    document.addEventListener(type, onPointerGesture, { capture: true, passive: true })
  }
  // What the page says about the media it plays, for the app's now playing
  // bar: a title, an artist and artwork. Sites rewrite these as they navigate,
  // so they are read again whenever the document's title or address changes.
  const isImage = (src) => /^https?:\/\//i.test(src || '')
  const youtubeVideoId = () => {
    if (!isYouTubeVideoPage()) return ''
    const current = new URL(location.href)
    if (current.hostname === 'youtu.be') return current.pathname.split('/')[1] || ''
    if (/^\/watch(\/|$)/.test(current.pathname)) return current.searchParams.get('v') || ''
    return current.pathname.split('/')[2] || ''
  }
  let described
  let describedFor
  let describedPlayer
  let describedMetadata
  const describe = (video) => {
    const locationKey = location.href
    const metadata = navigator.mediaSession?.metadata
    const title = metadata?.title || document.title
    const artist = metadata?.artist || ''
    if (described && describedFor === locationKey && describedPlayer === video &&
        describedMetadata === metadata && described.title === title && described.artist === artist) return described
    describedFor = locationKey
    describedPlayer = video
    describedMetadata = metadata
    const meta = { title, artist, art: [] }
    if (metadata) {
      const width = image => parseInt(image.sizes, 10) || Infinity
      // Prefer the smallest supplied picture; only a thumbnail is drawn.
      meta.art = metadata.artwork.filter(image => isImage(image.src))
        .sort((a, b) => width(a) - width(b))
        .slice(0, 3)
        .map(image => image.src)
    }
    if (!meta.art.length) {
      for (const selector of ['meta[property="og:image"]', 'meta[property="og:image:secure_url"]', 'meta[name="twitter:image"]']) {
        const node = document.querySelector(selector)
        if (node && isImage(node.content)) {
          meta.art = [node.content]
          break
        }
      }
    }
    if (!meta.art.length && isImage(video.poster)) meta.art = [video.poster]
    const videoId = youtubeVideoId()
    if (/^[\w-]{11}$/.test(videoId)) meta.art.unshift(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`)
    described = meta
    return described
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
      // Followed by the app's now playing bar until it is closed.
      let watched = false
      let lastWatchReport = ''
      let lastState = 0
      let originalFit
      // What the pinch works from: the app's display mode, its level and the styles it replaced.
      const framing = { mode: undefined, zoom: 0, saved: [], touchAction: undefined }
      let resumeAfterHandoff = false
      const focused = () => wanted || fullscreenPlayer === video
      const reported = () => focused() || watched
      const restoreFit = () => {
        if (!originalFit) return
        const [value, priority] = originalFit
        if (value) video.style.setProperty('object-fit', value, priority)
        else video.style.removeProperty('object-fit')
        originalFit = undefined
      }
      const sendState = (force = false) => {
        if (!video.isConnected) return
        const attached = focused()
        const paused = video.paused || video.ended
        if (!attached && !watched && paused) return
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
            paused,
            rate: video.playbackRate,
            volume: video.muted ? 0 : video.volume,
          }
          state.top = window.top === window
          const box = attached || (watched && state.top && video.videoWidth > 0) ? video.getBoundingClientRect() : null
          if (attached && box) {
            state.rect = [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)]
            state.pixels = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 0
          }
          if (watched) {
            // Audio and pictures in other frames do not hide the footer.
            state.shown = 0
            if (box && state.top && video.videoWidth > 0 && box.width > 0 && box.height > 0) {
              const w = Math.max(0, Math.min(box.right, window.innerWidth) - Math.max(box.left, 0))
              const h = Math.max(0, Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0))
              state.shown = (w * h) / (box.width * box.height)
            }
            Object.assign(state, describe(video))
          }
          const report = JSON.stringify(state)
          if (watched && !attached) {
            if (!force && report === lastWatchReport) return
            lastWatchReport = report
          }
          port.postMessage(report)
        } catch { /* the port is closing */ }
      }
      // A background video only needs its events; the heartbeat is for the
      // player PKTube is actually showing, and for the one its bar follows.
      const timer = setInterval(() => { if (reported()) sendState() }, 500)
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
        unbindActiveHold()
      }
      const onHoldStart = (event) => {
        if (!(video instanceof HTMLVideoElement)) return
        if (multiTouch || event.touches.length !== 1 || video.paused || video.ended) return
        const path = event.composedPath()
        if (path.some(node => node instanceof Element && node.matches('button,a,input,select,textarea,[role="button"]'))) return
        holdX = event.touches[0].clientX
        holdY = event.touches[0].clientY
        holdRate = video.playbackRate > 0 ? video.playbackRate : 1
        holdTimer = setTimeout(() => {
          holdTimer = undefined
          if (multiTouch || !video.isConnected || video.paused || video.ended) return
          holdActive = true
          if (holdRate !== 2) video.playbackRate = 2
          bindActiveHold()
        }, 800)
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
      const holdMoved = (touches) => touches.length !== 1 ||
        Math.hypot(touches[0].clientX - holdX, touches[0].clientY - holdY) >= SWIPE_START_PX
      const onHoldMoveActive = (event) => {
        if (!holdActive) return
        if (holdMoved(event.touches)) {
          suppressClickUntil = Date.now() + 350
          restoreHoldRate()
          return
        }
        if (event.cancelable) event.preventDefault()
        event.stopImmediatePropagation()
      }
      const onHoldEndActive = (event) => {
        if (!holdActive) return
        if (event.cancelable) event.preventDefault()
        event.stopImmediatePropagation()
        suppressClickUntil = Date.now() + 350
        restoreHoldRate()
      }
      const onHoldMove = (event) => {
        if (holdTimer && holdMoved(event.touches)) restoreHoldRate()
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
        // Prevent Android's earlier hold menu from cancelling the input.
        if (!holdTimer && !holdActive) return
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      // The passive listeners are harmless for scrolling; the non-passive
      // ones are added only after the hold takes effect (see bindActiveHold).
      let holdBound = false
      const bindHold = () => {
        if (holdBound) return
        holdBound = true
        holdStoppers.add(restoreHoldRate)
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
        holdStoppers.delete(restoreHoldRate)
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
      const reportAudible = () => {
        try {
          port.postMessage(JSON.stringify({
            kind: 'audible',
            playing: !video.paused && !video.ended,
            muted: video.muted || video.volume === 0,
          }))
        } catch { /* the port is closing */ }
      }
      const onAudible = () => {
        try {
          // One sound per page: a video that starts takes over from the others.
          if (!video.paused) {
            for (const other of document.querySelectorAll('video, audio')) {
              if (other !== video) other.pause()
            }
          }
        } catch { /* the page is changing */ }
        reportAudible()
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
        framings.delete(video)
        players.delete(video)
      })
      // The app's display mode: the base the picture shows in, and that a pinch starts from.
      const showMode = (mode) => {
        framing.mode = mode
        setZoom(video, 0)
        originalFit ??= [video.style.getPropertyValue('object-fit'), video.style.getPropertyPriority('object-fit')]
        video.style.setProperty('object-fit', ['contain', 'cover', 'fill'][mode] || 'contain', 'important')
      }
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
          framing.mode = undefined
          setZoom(video, 0)
          restoreFit()
        }
        // Followed by the app's now playing bar: it then reports its position
        // and how much of it is on screen, until it is closed.
        if (action === 'watch') {
          watched = true
          sendState(true)
        }
        if (action === 'unwatch') watched = false
        // A tap on the bar brings the picture back into view.
        if (action === 'reveal') video.scrollIntoView({ block: 'center', behavior: 'smooth' })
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
        // A pinch between whole and filled keeps the display mode it started from.
        if (action === 'resize' && (framing.mode !== value || framing.zoom === 0)) showMode(value)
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
      // A video can already be playing by the time the detector attaches.
      sendState(true)
      if (!video.paused && !video.ended) reportAudible()
      // The pinch and the speed drag act from the document (see framings): they
      // cancel a hold and settle the display mode an ended pinch leaves.
      framings.set(video, Object.assign(framing, {
        cancelHold: restoreHoldRate,
        show: showMode,
        report: (fit) => {
          try {
            port.postMessage(JSON.stringify({ kind: 'fit', fit }))
          } catch { /* the port is closing */ }
        },
      }))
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
