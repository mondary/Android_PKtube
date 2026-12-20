type CastCaption = {
  id: string; name: string; languageCode: string; kind?: string
  languageName?: string; trackName?: string; vssId?: string
}
export type PlayerCaptions = { tracks: CastCaption[]; currentId?: string }

type CaptionPlayer = {
  matches?(selector: string): boolean
  getPlayerResponse?(): { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: unknown[] } } }
  getOptions?(): string[]
  getOption?(module: string, key: string): unknown
  loadModule?(module: string): unknown
  setOption?(module: string, key: string, value: unknown): unknown
  isSubtitlesOn?(): boolean
}

function label(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object') return ''
  if ('simpleText' in value && typeof value.simpleText === 'string') return value.simpleText.trim()
  if ('runs' in value && Array.isArray(value.runs)) return value.runs.map(run => run?.text).join('').trim()
  return ''
}

// Keep YouTube's .en / a.en convention even before its menu loads. A long
// custom name must not collide with another track sharing its first 80 chars.
function captionId(base: string, variant: string): string {
  if (!variant) return base
  if (base.length + variant.length < 80 && /^[\w.%+-]+$/.test(variant)) return `${base}.${variant}`
  let hash = 0
  for (let i = 0; i < variant.length; i++) hash = Math.imul(31, hash) + variant.charCodeAt(i) | 0
  return `${base}~${(hash >>> 0).toString(36)}`
}

function describe(value: unknown, response = false): CastCaption | undefined {
  if (!value || typeof value !== 'object') return
  const track = value as Record<string, unknown>
  const code = track.languageCode
  if (typeof code !== 'string' || !/^[a-z]{2,3}(?:[-_][a-z0-9]{1,8}){0,3}$/i.test(code)) return
  const vss = label(track.vssId ?? track.vss_id)
  const auto = track.kind === 'asr' || vss.startsWith('a.')
  const base = (auto ? 'a.' : '.') + code
  const suffix = vss.startsWith(`${base}.`) ? vss.slice(base.length + 1) : ''
  // In the response `name` is a localized display label. In the captions
  // API it is the optional custom track name required by setOption and MDX.
  const language = label(track.languageName)
  const name = label(track.name)
  const menuName = !response && typeof track.name === 'string' && name !== language && vss !== base ? name : ''
  const custom = label(track.trackName) || menuName || suffix
  const display = label(track.displayName) || (response ? name : '') ||
    (custom ? `${language || code} - ${custom}` : language || name || code)
  const id = captionId(base, suffix || custom)
  const result: CastCaption = { id, name: display.slice(0, 80), languageCode: code }
  if (auto) result.kind = 'asr'
  if (custom) result.trackName = custom
  if (language && language !== display) result.languageName = language.slice(0, 80)
  if (vss && vss !== id && vss.length <= 80 && /^[\w.%+-]+$/.test(vss)) result.vssId = vss
  return result
}

/** Read-only for polling. Only an explicit selection may load captions or
 * change preferences. Never infer a successful switch from setOption alone. */
export function readCastCaptions(player: CaptionPlayer, selectId?: string): PlayerCaptions | undefined {
  try {
    if (!player || player.matches?.('.ad-showing, .ad-interrupting')) return
    const tracks: CastCaption[] = []
    const seen = new Set<string>()
    let selection: { languageCode: string; kind: string; name: string } | undefined
    const add = (values: unknown, response: boolean) => {
      if (!Array.isArray(values)) return
      for (const value of values) {
        if (tracks.length === 200) break
        const track = describe(value, response)
        if (!track || seen.has(track.id)) continue
        seen.add(track.id)
        if (track.id === selectId) {
          // The local API needs the complete name, not the bounded wire label.
          selection = { languageCode: track.languageCode, kind: track.kind ?? '', name: track.trackName ?? '' }
        }
        if (track.trackName) track.trackName = track.trackName.slice(0, 80)
        tracks.push(track)
      }
    }
    add(player.getOption?.('captions', 'tracklist'), false)
    const hasMenu = tracks.length > 0
    if (!hasMenu) add(player.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks, true)

    if (selectId !== undefined) {
      if (!player.setOption || (selectId !== '' && !selection)) return
      const modules = player.getOptions?.()
      if (modules ? !modules.includes('captions') : !hasMenu) {
        if (modules && !player.loadModule) return
        if (player.loadModule?.('captions') === false) return
      }
      if (player.setOption('captions', 'track', selection ?? {}) === false) return
    }

    const result: PlayerCaptions = { tracks }
    const enabled = player.isSubtitlesOn?.()
    if (enabled === false) return { tracks, currentId: '' }
    const current = player.getOption?.('captions', 'track')
    if (!current || typeof current !== 'object' || Array.isArray(current)) return result
    if (!Object.keys(current).length) return enabled ? result : { tracks, currentId: '' }
    if ('translationLanguage' in current && current.translationLanguage) return result
    const vss = 'vss_id' in current ? current.vss_id : 'vssId' in current ? current.vssId : undefined
    if (typeof vss === 'string' && seen.has(vss)) return { tracks, currentId: vss }
    const active = describe(current)
    if (!active) return result
    if (!tracks.length) add([current], false)
    if (vss || 'kind' in current || active.trackName) {
      if (seen.has(active.id)) result.currentId = active.id
    } else {
      const matches = tracks.filter(track => track.languageCode === active.languageCode)
      if (matches.length === 1) result.currentId = matches[0].id
    }
    return result
  } catch {
    // The watch page can replace the player during a navigation.
    return undefined
  }
}
