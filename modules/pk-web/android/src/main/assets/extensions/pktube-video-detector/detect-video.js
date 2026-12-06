(() => {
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

  const sent = new Set()
  const report = (url) => {
    if (!nativeUrl(url) || sent.has(url)) return
    sent.add(url)
    void browser.runtime.sendNativeMessage('pktube-video-detector', JSON.stringify({
      type: 'pktube-video', url, title: document.title || '', pageUrl: location.href,
    })).catch(() => sent.delete(url))
  }
  const isMediaUrl = (url) => /\.(mp4|m4v|webm|mov|m3u8|mpd)(?:[?#]|$)/i.test(url)
  const scan = () => {
    const videos = Array.from(document.querySelectorAll('video'))
    const candidates = []
    if (isYouTubeVideoPage() && videos.length > 0) candidates.push(location.href)
    for (const video of videos) {
      candidates.push(video.currentSrc, video.src)
      for (const source of video.querySelectorAll('source[src]')) candidates.push(source.src)
    }
    for (const link of document.querySelectorAll('a[href]')) {
      if (isMediaUrl(link.href)) candidates.push(link.href)
    }
    for (const resource of performance.getEntriesByType('resource')) {
      if (isMediaUrl(resource.name)) candidates.push(resource.name)
    }
    for (const url of candidates) report(url)
  }

  const observer = new MutationObserver(scan)
  observer.observe(document.documentElement, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['src', 'href'],
  })
  document.addEventListener('loadedmetadata', scan, true)
  document.addEventListener('durationchange', scan, true)
  try {
    const resources = new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) if (isMediaUrl(entry.name)) report(entry.name)
    })
    resources.observe({ type: 'resource', buffered: true })
  } catch {}
  scan()
})()
