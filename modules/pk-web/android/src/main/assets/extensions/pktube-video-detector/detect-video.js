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

  let lastSent = ''
  const scan = () => {
    const videos = Array.from(document.querySelectorAll('video'))
    const video = videos.find((item) =>
      nativeUrl(item.currentSrc || item.src || item.querySelector('source[src]')?.src),
    )
    let url = ''
    let title = document.title || ''

    if (isYouTubeVideoPage() && videos.length > 0) {
      url = location.href
    } else if (video) {
      url = video.currentSrc || video.src || video.querySelector('source[src]')?.src || ''
      title = video.getAttribute('aria-label') || title
    } else {
      const frame = Array.from(document.querySelectorAll('iframe[src]')).find((item) => isYouTube(item.src))
      const link = frame
        ? null
        : Array.from(document.querySelectorAll('a[href]')).find((item) =>
            /\.(mp4|m4v|webm|mov|m3u8)(?:[?#]|$)/i.test(item.href),
          )
      url = frame?.src || link?.href || ''
    }

    if (!nativeUrl(url) || url === lastSent) return
    lastSent = url
    void browser.runtime.sendMessage({ type: 'pktube-video', url, title })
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
  scan()
})()
