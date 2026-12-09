/** Host of a stream URL without www, or '' when the URL is unusable. */
export const streamHost = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** The quality written in a stream address, e.g. "1080p"; '' when none. */
export const streamQuality = (url: string): string => {
  const path = url.split(/[?#]/)[0]
  const fourK = path.match(/(?:^|[^\d])4k(?:[^\d]|$)/i)
  if (fourK) return '2160p'
  const pixels = path.match(/(?:^|[^\d])(\d{3,4})p(?:[^\d]|$)/i)
  if (!pixels) return ''
  const height = Number.parseInt(pixels[1], 10)
  return height >= 144 && height <= 2160 ? `${height}p` : ''
}

/**
 * Streams from the same server directory are the same feed: a master playlist
 * and its quality variants. The directory key groups them.
 */
export const streamGroup = (url: string): string => {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname
    const directory = path.slice(0, path.lastIndexOf('/') + 1)
    return `${parsed.origin}${directory}`
  } catch {
    return url
  }
}

const qualityOf = (url: string): number => {
  const quality = streamQuality(url)
  return quality ? Number.parseInt(quality, 10) : 0
}

/**
 * Which of two streams of the same group to keep: a master playlist (no
 * quality in the address) beats its numbered variants, otherwise the highest
 * quality wins, and the first seen wins a tie.
 */
export function preferStream<T extends { url: string }>(current: T, incoming: T): T {
  const currentQuality = qualityOf(current.url)
  const incomingQuality = qualityOf(incoming.url)
  if (currentQuality === 0 && incomingQuality > 0) return current
  if (incomingQuality === 0 && currentQuality > 0) return incoming
  if (incomingQuality > currentQuality) return incoming
  return current
}

/** "host · 1080p", or just the host when the address carries no quality. */
export const streamLabel = (url: string): string => {
  const host = streamHost(url)
  if (!host) return ''
  const quality = streamQuality(url)
  return quality ? `${host} · ${quality}` : host
}
