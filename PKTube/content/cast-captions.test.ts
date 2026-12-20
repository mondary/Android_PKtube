import { expect, it } from 'bun:test'
import { readCastCaptions } from './cast-captions'

const english = { languageCode: 'en', languageName: 'English', name: '', kind: '', vss_id: '.en' }
const automatic = { ...english, kind: 'asr', vss_id: 'a.en', displayName: 'English (auto-generated)' }
const named = { ...english, name: 'SDH', displayName: 'English - SDH', vss_id: '.en.SDH' }

function response(captionTracks: unknown[]) {
  return { captions: { playerCaptionsTracklistRenderer: { captionTracks } } }
}

it('keeps stable choices before the menu loads without exposing URLs or loading captions on a poll', () => {
  let loads = 0
  const player = {
    getPlayerResponse: () => response([
      { languageCode: 'en', name: { simpleText: 'English' }, vssId: '.en', baseUrl: 'https://private' },
      { languageCode: 'en', name: { runs: [{ text: 'English' }, { text: ' (auto-generated)' }] }, vssId: 'a.en' },
      { languageCode: 'en', name: { simpleText: 'English - SDH' }, vssId: '.en.SDH' },
    ]),
    loadModule: () => loads++,
  }
  const initial = readCastCaptions(player)
  expect(initial?.tracks).toEqual([
    { id: '.en', languageCode: 'en', name: 'English' },
    { id: 'a.en', languageCode: 'en', name: 'English (auto-generated)', kind: 'asr' },
    { id: '.en.SDH', languageCode: 'en', name: 'English - SDH', trackName: 'SDH' },
  ])
  expect(initial?.currentId).toBeUndefined()
  expect(loads).toBe(0)
  const menu = readCastCaptions({ getOption: (_, key) => key === 'tracklist' ? [named, english, automatic, named] : named })
  expect(menu?.tracks.map(track => track.id)).toEqual(['.en.SDH', '.en', 'a.en'])
  expect(menu?.tracks[0]).toMatchObject({ languageName: 'English', trackName: 'SDH' })
  expect(menu?.currentId).toBe(initial?.tracks[2].id)
})

it('loads the captions module only on selection and waits for player feedback before marking a track active', () => {
  const calls: unknown[] = []
  let current: unknown
  const player = {
    getPlayerResponse: () => response([{ languageCode: 'en', kind: 'asr', baseUrl: 'https://private' }]),
    getOption: (_: string, key: string) => key === 'track' ? current : undefined,
    getOptions: () => [],
    loadModule: (module: string) => calls.push(module),
    setOption: (...args: unknown[]) => calls.push(args),
  }
  expect(readCastCaptions(player, 'a.en')?.currentId).toBeUndefined()
  expect(calls).toEqual(['captions', ['captions', 'track', { languageCode: 'en', name: '', kind: 'asr' }]])
  current = automatic
  expect(readCastCaptions(player)?.currentId).toBe('a.en')
})

it('selects named captions independently of audio, preserves the previous report during a switch, and sends {} for Off', () => {
  const changes: unknown[] = []
  let current: unknown = english
  const player = {
    getOption: (_: string, key: string) => key === 'tracklist' ? [automatic, named, english] : current,
    setOption: (...args: unknown[]) => changes.push(args),
  }
  expect(readCastCaptions(player, '.en.SDH')?.currentId).toBe('.en')
  current = named
  expect(readCastCaptions(player, '')?.currentId).toBe('.en.SDH')
  current = {}
  expect(readCastCaptions(player)?.currentId).toBe('')
  expect(changes).toEqual([
    ['captions', 'track', { languageCode: 'en', name: 'SDH', kind: '' }],
    ['captions', 'track', {}],
  ])
})

it('does not guess between manual and ASR or apply stale, rejected or unavailable selections', () => {
  const menu = { getOption: (_: string, key: string) => key === 'tracklist' ? [english, automatic] : { languageCode: 'en' } }
  expect(readCastCaptions(menu)?.currentId).toBeUndefined()
  expect(readCastCaptions(menu, '.en')).toBeUndefined()
  expect(readCastCaptions({ ...menu, setOption: () => false }, '')).toBeUndefined()
  let changes = 0
  const player = { ...menu, setOption: () => changes++ }
  expect(readCastCaptions(player, '.fr')).toBeUndefined()
  expect(readCastCaptions({ ...player, matches: () => true }, '.en')).toBeUndefined()
  expect(changes).toBe(0)
})

it('selects a language past the first 64 entries and distinguishes long names with a common prefix', () => {
  const tracks = Array.from({ length: 70 }, (_, index) => ({ languageCode: 'fr-CA', name: 'x'.repeat(100) + index }))
  const menu = readCastCaptions({ getOption: (_, key) => key === 'tracklist' ? tracks : tracks[69] })!
  expect(menu.tracks.every(track => track.name.length <= 80 && track.id.length <= 80)).toBe(true)
  expect(menu.currentId).toBe(menu.tracks[69].id)
  expect(menu.currentId).not.toBe(menu.tracks[0].id)
  let selected: unknown
  readCastCaptions({ getOption: () => tracks, setOption: (_, __, value) => { selected = value } }, menu.currentId)
  expect(selected).toMatchObject({ languageCode: 'fr-CA', name: tracks[69].name })
})
