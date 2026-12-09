/**
 * A detected video can be a YouTube embed (`/embed/ID` or `youtu.be/ID`). The
 * app's own player opens the watch page; the embed page refuses to start
 * outside its parent site ("watch on YouTube", error 153). Watch, Shorts and
 * live pages are already playable and come back untouched.
 */
export function toYouTubeWatchUrl(value: string): string {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '')
    if (host !== 'youtube.com' && host !== 'youtu.be' && host !== 'youtube-nocookie.com') return value
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0]
      return id ? `https://m.youtube.com/watch?v=${id}` : value
    }
    const embed = /^\/(?:embed|v|e)\/([A-Za-z0-9_-]{6,20})/.exec(url.pathname)?.[1]
    return embed ? `https://m.youtube.com/watch?v=${embed}` : value
  } catch {
    return value
  }
}
