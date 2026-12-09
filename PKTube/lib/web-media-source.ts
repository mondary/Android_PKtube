/** What a page media element last reported about itself, for the small player. */
export type WebMediaState = {
  tab: string
  playing: boolean
  muted: boolean
  ended?: boolean
  /** When it last started to play; 0 as long as it never did. */
  startedAt: number
}

export type WebMediaSource = WebMediaState & { key: string }

const before = (a: WebMediaState, b: WebMediaState, preferTab?: string) => {
  // What plays comes before what waits.
  if (a.playing !== b.playing) return a.playing
  if (preferTab !== undefined && (a.tab === preferTab) !== (b.tab === preferTab)) return a.tab === preferTab
  if (a.muted !== b.muted) return !a.muted
  return a.startedAt > b.startedAt
}

/**
 * The one media the small player speaks for, in any tab.
 *
 * A video that was started keeps its place while it is paused, so that it can
 * be resumed. One that never played, or that ended, does not qualify. What
 * plays wins over what waits, a chosen tab's own media over another tab's,
 * sound over silence, and the most recent start over an older one.
 */
export function pickWebMediaSource(
  media: Record<string, WebMediaState>,
  options: { playingOnly?: boolean; preferTab?: string } = {},
): WebMediaSource | null {
  let best: WebMediaSource | null = null
  for (const [key, item] of Object.entries(media)) {
    if (item.startedAt <= 0 || item.ended === true || (options.playingOnly && !item.playing)) continue
    if (!best || before(item, best, options.preferTab)) best = { key, ...item }
  }
  return best
}
