export function installExternalLinks() {
  if (!window.isAndroid || window !== window.top || !window.NouTubeI?.openExternalLink) return
  if (location.hostname !== 'youtube.com' && !location.hostname.endsWith('.youtube.com')) return

  // YouTube's router may consume the click without navigating or opening a
  // WebView window. Read the actual link before the router handles it.
  window.addEventListener('click', (event) => {
    if (!event.isTrusted || !event.cancelable || event.button !== 0 || event.defaultPrevented) return

    const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement)
    if (!link?.hasAttribute('href') || link.hasAttribute('download')) return
    if (link.protocol !== 'https:' && link.protocol !== 'http:') return
    if (link.origin === location.origin && link.pathname !== '/redirect' && link.pathname !== '/attribution_link') return

    if (window.NouTubeI.openExternalLink?.(window.NouTubeToken || '', link.href)) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, true)
}
