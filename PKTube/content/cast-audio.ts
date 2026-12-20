import { originalLabels } from './audio'
import type { PlayerCaptions } from './cast-captions'

export type CastVoice = { id: string; name: string; original: boolean; autoDubbed: boolean }
export type PlayerAudio = { tracks: CastVoice[]; currentId: string; captions?: PlayerCaptions }

type AudioPlayer = {
  matches?(selector: string): boolean
  getAvailableAudioTracks?(): unknown[]
  getAudioTrack?(): unknown
  setAudioTrack?(track: unknown): unknown
  getPlayerResponse?(): { streamingData?: { adaptiveFormats?: { audioTrack?: unknown }[] } }
}

function isLanguage(value: unknown): value is {
  id?: string; name?: string; displayName?: string; isAutoDubbed?: boolean
  getId?(): string; getName?(): string; getIsAutoDubbed?(): boolean
} {
  return !!value && typeof value === 'object' &&
    (('getId' in value && typeof value.getId === 'function') || ('id' in value && typeof value.id === 'string'))
}

// Track objects are private to each player. Only the language info ID (e.g.
// fr.4, fr-CA.10), not an array index or a caption code, travels over MDX.
function describe(track: unknown): CastVoice | undefined {
  if (!track || typeof track !== 'object') return
  const info: unknown = 'getLanguageInfo' in track && typeof track.getLanguageInfo === 'function'
    ? track.getLanguageInfo() : Object.values(track).find(v => isLanguage(v) && 'isDefault' in v) ?? track
  if (!isLanguage(info)) return
  const id = info.getId?.() ?? info.id
  if (typeof id !== 'string' || !/^[a-zA-Z]{2,3}(?:[-_][\w-]+)?(?:\.\d+)?$/.test(id) || id === 'und') return
  const name = String(info.getName?.() || info.name || info.displayName || id.split('.')[0]).slice(0, 100)
  const autoDubbed = Boolean(info.getIsAutoDubbed?.() ?? info.isAutoDubbed ??
    ('isAutoDubbed' in track && typeof track.isAutoDubbed === 'function' && track.isAutoDubbed()))
  const lower = name.toLowerCase()
  const original = !autoDubbed && (id.endsWith('.4') || originalLabels.some(label => lower.includes(label)))
  return { id, name, original, autoDubbed }
}

/** Shared by the phone's Cast action and PKTube TV's watch player. */
export function readCastAudio(player: AudioPlayer, selectId?: string): PlayerAudio | undefined {
  try {
    if (!player || player.matches?.('.ad-showing, .ad-interrupting')) return
    const tracks: CastVoice[] = []
    const seen = new Set<string>()
    let selected: unknown
    const add = (track: unknown) => {
      const voice = describe(track)
      if (!voice || seen.has(voice.id) || tracks.length >= 80) return
      seen.add(voice.id)
      tracks.push(voice)
      if (voice.id === selectId) selected = track
    }
    for (const track of player.getAvailableAudioTracks?.() ?? []) add(track)
    if (selectId) {
      if (!selected || !player.setAudioTrack || player.setAudioTrack(selected) === false) return
    }
    // During startup, formats can be ready before the player menu. They are
    // useful for a sender, but cannot be passed to the TV's setAudioTrack.
    if (!tracks.length && !selectId) {
      for (const format of player.getPlayerResponse?.()?.streamingData?.adaptiveFormats ?? []) add(format.audioTrack)
    }
    const current = player.getAudioTrack?.()
    add(current)
    return { tracks, currentId: describe(current)?.id ?? '' }
  } catch {
    // The player can be replaced during a watch-page navigation.
    return undefined
  }
}
