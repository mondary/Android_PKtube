import { describe, expect, it } from 'bun:test'
import { isDirectStream, streamSaverOrder } from './stream-download'

describe('stream download order', () => {
  it('buffers a direct file before handing it to the extractor', () => {
    expect(streamSaverOrder('https://cdn.example/movie.mp4?token=1', true, true)).toEqual(['direct', 'extractor'])
  })

  it('lets the extractor reassemble HLS and DASH playlists', () => {
    expect(streamSaverOrder('https://cdn.example/master.m3u8?token=1', true, true)).toEqual(['extractor'])
    expect(streamSaverOrder('https://cdn.example/manifest.mpd', true, true)).toEqual(['extractor'])
  })

  it('skips a downloader the build does not provide', () => {
    expect(streamSaverOrder('https://cdn.example/movie.mp4', false, true)).toEqual(['extractor'])
    expect(streamSaverOrder('https://cdn.example/movie.mp4', true, false)).toEqual(['direct'])
    expect(streamSaverOrder('https://cdn.example/movie.mp4', false, false)).toEqual([])
  })

  it('does not treat opaque or non-http addresses as direct files', () => {
    expect(isDirectStream('blob:https://cdn.example/1234')).toBe(false)
    expect(isDirectStream('https://cdn.example/movie.m3u8')).toBe(false)
    expect(isDirectStream('https://cdn.example/movie.MPD#t=1')).toBe(false)
  })
})
