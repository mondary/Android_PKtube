import { readFileSync } from 'node:fs'
import { expect, test } from 'bun:test'

const source = readFileSync(
  new URL('../modules/nou-tube-view/android/src/main/res/raw/nou_car_catalog.js', import.meta.url),
  'utf8',
)
const extract = new Function(`return (${source})`)() as (kind: string, data: unknown) => unknown[]
const first = 'VideoId0001'
const second = 'VideoId0002'

test('makes YouTube search results playable, omitting duplicate, promotional and unrelated entries', () => {
  const video = { videoId: first, headline: { runs: [{ text: 'A documentary' }] } }
  const data = { contents: [{ videoWithContextRenderer: video }, { videoWithContextRenderer: video },
    { adSlotRenderer: { videoRenderer: { videoId: second, title: { simpleText: 'An ad' } } } },
    { compactPlaylistRenderer: { playlistId: 'PL_other', title: 'Unrelated playlist' } }] }

  expect(extract('video', JSON.stringify(data))).toEqual([
    { id: first, title: 'A documentary', subtitle: '', artwork: '' },
  ])
})

test('returns the videos in Watch Later in listed order, excluding unavailable entries', () => {
  const data = { contents: { playlistVideoListRenderer: { contents: [
    { playlistVideoRenderer: { videoId: second, title: { simpleText: 'Watch second' } } },
    { playlistVideoRenderer: { videoId: first, title: { simpleText: 'Watch first' }, isPlayable: false } },
    { playlistVideoRenderer: { videoId: 'VideoId0003', title: { simpleText: 'Watch third' } } },
  ] } } }
  expect(extract('video', data)).toMatchObject([
    { id: second, title: 'Watch second' },
    { id: 'VideoId0003', title: 'Watch third' },
  ])
})

test('returns account playlist folders, leaving Watch Later as its own tab', () => {
  const data = { contents: [
    { gridPlaylistRenderer: { playlistId: 'WL', title: 'Watch Later' } },
    { gridPlaylistRenderer: { playlistId: 'PL_older_fixture', title: { simpleText: 'Old collection' } } },
    { lockupViewModel: {
      contentId: 'PL_new_fixture',
      contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
      metadata: { lockupMetadataViewModel: { title: { content: 'New collection' } } },
    } },
  ] }
  expect(extract('playlist', data)).toEqual([
    { id: 'PL_older_fixture', title: 'Old collection', artwork: '' },
    { id: 'PL_new_fixture', title: 'New collection', artwork: '' },
  ])
  expect(extract('playlist', { alerts: [{ alertRenderer: {} }] })).toEqual([])
})
