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
  const attach = (video) => {
    if (players.has(video) || players.size >= MAX_STREAMS || !(video.currentSrc || video.src || video.srcObject)) return
    try {
      const port = browser.runtime.connectNative(NATIVE_APP)
      players.set(video, port)
      // Only a player PKTube opened sends its position: a page can hold many
      // videos and each open port would otherwise talk every half second.
      let wanted = false
      let lastState = 0
      const sendState = (force = false) => {
        if (!wanted || !video.isConnected) return
        const now = Date.now()
        if (!force && now - lastState < 450) return
        lastState = now
        try {
          port.postMessage(JSON.stringify({
            kind: 'state',
            current: video.currentTime || 0,
            duration: Number.isFinite(video.duration) ? video.duration : 0,
            paused: video.paused,
            buffered: video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0,
          }))
        } catch { /* the port is closing */ }
      }
      const timer = setInterval(() => sendState(), 500)
      for (const name of ['play', 'pause', 'seeked', 'durationchange', 'ended']) {
        video.addEventListener(name, () => sendState(true))
      }
      port.onDisconnect.addListener(() => {
        clearInterval(timer)
        players.delete(video)
      })
      port.onMessage.addListener(({ action, value }) => {
        if (action === 'open') {
          wanted = true
          video.scrollIntoView({ block: 'center' })
          if (video.paused) video.play().catch(() => {})
          sendState(true)
        }
        if (action === 'release') wanted = false
        if (action === 'pause') video.pause()
        if (action === 'play') video.play().catch(() => {})
        if (action === 'seek') {
          const duration = Number.isFinite(video.duration) ? video.duration : 0
          video.currentTime = Math.min(Math.max(0, value), duration || value)
          sendState(true)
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
    } catch { /* The next scan retries when the native delegate is ready. */ }
  }
  const scan = () => {
    for (const [video, port] of players) {
      if (!video.isConnected) {
        players.delete(video)
        port.disconnect()
      }
    }
    const videos = Array.from(document.querySelectorAll('video'))
    if (isYouTubeVideoPage() && videos.length > 0) report(location.href, true)
    for (const video of videos) {
      attach(video)
      report(video.currentSrc, true)
      report(video.src, true)
      for (const source of video.querySelectorAll('source[src]')) report(source.src, true)
    }
    for (const frame of document.querySelectorAll('iframe[src]')) {
      if (isYouTube(frame.src) && /\/embed\/[^/?#]+/.test(frame.src)) report(frame.src, true)
    }
    for (const link of document.querySelectorAll('a[href]')) report(link.href)
    for (const resource of performance.getEntriesByType('resource')) report(resource.name)
  }

  // Busy pages change their markup hundreds of times a second; one scan per pause is enough.
  let scheduled = false
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    setTimeout(() => {
      scheduled = false
      scan()
    }, 300)
  }

  new MutationObserver(schedule).observe(document.documentElement || document, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['src', 'href'],
  })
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
