/**
 * YouTube Mobile's tabs dispatch `navigate` to its router. Reissuing the
 * current Home route loads the browse response in the existing document.
 * Clicking the already selected tab would only scroll it to the top.
 */
export function refreshMobileHome(page: Window = window, timeoutMs = 6_000): Promise<boolean> {
  const { href, protocol, hostname, pathname } = page.location
  if (protocol !== 'https:' || hostname !== 'm.youtube.com' || pathname !== '/') return Promise.resolve(false)

  return new Promise((resolve) => {
    const finish = (completed: boolean) => {
      clearTimeout(timer)
      page.removeEventListener('state-navigateend', onNavigateEnd)
      resolve(completed)
    }
    const onNavigateEnd = (event: Event) => {
      const { href: destination, data } = (event as CustomEvent).detail || {}
      // The native view checks for rendered content afterward. Here we only
      // acknowledge a completed router navigation for this exact route.
      finish(destination === href && page.location.href === href && !data?.response?.response?.responseContext?.errors)
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    page.addEventListener('state-navigateend', onNavigateEnd)
    page.dispatchEvent(new CustomEvent('navigate', {
      detail: {
        href,
        pushState: false,
        endpoint: {
          commandMetadata: { webCommandMetadata: { url: '/', apiUrl: '/youtubei/v1/browse' } },
          browseEndpoint: { browseId: 'FEwhat_to_watch' },
        },
      },
    }))
  })
}
