// A direct media file can be fetched again with the same referer, user agent
// and cookies the player already uses. A playlist (HLS/DASH) describes
// segments instead of holding the film, so it still needs yt-dlp to merge.
const PLAYLIST = /\.(m3u8|mpd)(?:$|[?#])/i

/** True when the address is a media file yt-dlp is not needed to reassemble. */
export const isDirectStream = (url: string): boolean =>
  /^https?:\/\//i.test(url) && !PLAYLIST.test(url)

export type StreamSaver = 'direct' | 'extractor'

/**
 * Which downloaders to try, in order. A playable direct file is buffered by
 * the app first: no extractor can refuse a stream the player just read. The
 * extractor stays as the fallback (and is the only option for playlists).
 */
export function streamSaverOrder(url: string, hasDirect: boolean, hasExtractor: boolean): StreamSaver[] {
  const savers: StreamSaver[] = []
  if (hasDirect && isDirectStream(url)) savers.push('direct')
  if (hasExtractor) savers.push('extractor')
  return savers
}
