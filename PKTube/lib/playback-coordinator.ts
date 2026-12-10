import PKWebModule from '@/modules/pk-web'
import { pausePlayer } from '@/lib/split-view'

export type PlaybackOwner =
  | { kind: 'youtube'; id: string }
  | { kind: 'web'; id: string }
  | { kind: 'native'; id: string }
  | { kind: 'cast'; id: string }

let active: PlaybackOwner | null = null
let pauseYouTube: (() => void) | null = null

/** MainPageContent owns the YouTube view; this is how the coordinator pauses it. */
export function setYouTubePause(pause: (() => void) | null) {
  pauseYouTube = pause
}

const same = (a: PlaybackOwner, b: PlaybackOwner) => a.kind === b.kind && a.id === b.id

/**
 * One sound at a time. Every engine calls this as it starts, and the previous
 * one is paused. A new web page pauses the other tabs itself (only it knows
 * which tab is speaking), so the coordinator leaves the old web player alone
 * in that case; pausing every page there would also stop the new one.
 */
export function claimPlayback(owner: PlaybackOwner) {
  const previous = active
  active = owner
  if (!previous || same(previous, owner)) return
  // The YouTube view is one page: a new video replaces the old one there.
  if (previous.kind === 'youtube' && owner.kind === 'youtube') return
  if (previous.kind === 'youtube') {
    pausePlayer()
    pauseYouTube?.()
  } else if (previous.kind === 'web') {
    if (owner.kind !== 'web') void PKWebModule.pauseAllVideos().catch(() => undefined)
  } else if (previous.kind === 'native') {
    void PKWebModule.pauseNativePlayer().catch(() => undefined)
  }
}

export function releasePlayback(owner: PlaybackOwner) {
  if (active && same(active, owner)) active = null
}
