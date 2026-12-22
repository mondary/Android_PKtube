/** Height of the now playing bar, above the system navigation area. */
export const NOW_PLAYING_HEIGHT = 64

const HTTP = /^https?:\/\//i

export type MediaMeta = { title: string; artist: string; art: string[] }

export type Sounding = { tab: string; playing: boolean; muted: boolean; startedAt: number }

const line = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** "Song - YouTube" reads as "Song" on a line that has room for one title. */
export const cleanMediaTitle = (title: string) => title.replace(/\s*[-–|·]\s*YouTube(?:\s+Music)?\s*$/i, '').trim()

/**
 * What the page says about its media, as its player reports it with each
 * state: a title, an artist and artwork addresses. Undefined when it says
 * nothing.
 */
export function mediaMeta(state: unknown): MediaMeta | undefined {
  if (!state || typeof state !== 'object') return undefined
  const source = state as Record<string, unknown>
  const art = Array.isArray(source.art)
    ? source.art.filter((url): url is string => typeof url === 'string' && HTTP.test(url)).slice(0, 4)
    : []
  const title = cleanMediaTitle(line(source.title, 180))
  const artist = line(source.artist, 120)
  return title || artist || art.length ? { title, artist, art } : undefined
}

/**
 * The media that started to sound since the previous report. A muted video a
 * feed autoplays never counts, a video started or unmuted does, and the latest
 * start wins when two pages play at once.
 */
export function startedSounding(
  before: Record<string, Sounding>,
  after: Record<string, Sounding>,
): { tab: string; id: string } | null {
  let chosen: { tab: string; id: string } | null = null
  let latest = -Infinity
  for (const [id, item] of Object.entries(after)) {
    const prior = before[id]
    const sounding = item.playing && !item.muted
    if (!sounding || (prior?.playing && !prior.muted)) continue
    if (item.startedAt > latest) {
      latest = item.startedAt
      chosen = { tab: item.tab, id }
    }
  }
  return chosen
}

/**
 * Whether the followed picture is on screen: the page is then the player, and
 * the bar leaves it alone. A player inside another frame reports its place
 * inside that frame, so it can never be known to be in view.
 */
export const pictureOnScreen = (state: { top?: boolean; shown?: number } | undefined) =>
  state?.top === true && (state.shown ?? 0) >= 0.5
