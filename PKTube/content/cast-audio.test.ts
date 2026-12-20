import { expect, it } from 'bun:test'
import { readCastAudio } from './cast-audio'

it('retains the spoken French ID and marks automatic dubbing separately from the original', () => {
  const original = { getLanguageInfo: () => ({ getId: () => 'fr.4', getName: () => 'Français' }) }
  const dubbed = { getLanguageInfo: () => ({ getId: () => 'en.10', getName: () => 'English', getIsAutoDubbed: () => true }) }
  const player = { getAudioTrack: () => original, getAvailableAudioTracks: () => [dubbed, original, original] }
  expect(readCastAudio(player)).toEqual({ currentId: 'fr.4', tracks: [
    { id: 'en.10', name: 'English', autoDubbed: true, original: false },
    { id: 'fr.4', name: 'Français', autoDubbed: false, original: true },
  ] })
})

it('selects by ID on the receiving player even if its menu is in another order', () => {
  const en = { B: { name: 'English original', id: 'en.4', isDefault: true } }
  const fr = { B: { name: 'Français', id: 'fr-CA.10', isDefault: false, isAutoDubbed: true } }
  let current = en
  const player = { getAudioTrack: () => current, getAvailableAudioTracks: () => [en, fr],
    setAudioTrack: (track: unknown) => { if (track === fr) current = fr } }
  expect(readCastAudio(player, 'fr-CA.10')?.currentId).toBe('fr-CA.10')
  expect(readCastAudio(player, 'de.4')).toBeUndefined()
  expect(readCastAudio({ ...player, setAudioTrack: () => false }, 'en.4')).toBeUndefined()
  expect(readCastAudio({ ...player, matches: () => true }, 'en.4')).toBeUndefined()
})

it('uses audio formats when the menu is late and never mistakes subtitle tracks for voice tracks', () => {
  const format = { audioTrack: { id: 'en.4', displayName: 'English' } }
  const player = { getPlayerResponse: () => ({ streamingData: { adaptiveFormats: [format, format, {}] }, captions: { languageCode: 'fr' } }) }
  expect(readCastAudio(player)?.tracks.map(track => track.id)).toEqual(['en.4'])
  expect(readCastAudio(player, 'en.4')).toBeUndefined()
})
