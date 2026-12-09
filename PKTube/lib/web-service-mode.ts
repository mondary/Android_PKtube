const CHROMELESS_SERVICE_HOSTS = new Set(['facebook.com', 'instagram.com', 'x.com'])

/** Whether a service opened from the launcher should fill the screen without browser controls. */
export function isChromelessService(serviceUrl: string | undefined) {
  if (!serviceUrl) return false

  try {
    const host = new URL(serviceUrl).hostname.toLowerCase()
    return [...CHROMELESS_SERVICE_HOSTS].some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}
