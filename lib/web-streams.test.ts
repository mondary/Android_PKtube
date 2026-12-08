import { describe, expect, test } from 'bun:test'
import { preferStream, streamGroup, streamHost, streamLabel, streamQuality } from './web-streams'

describe('stream naming', () => {
  test('reads host and quality from the address', () => {
    expect(streamHost('https://www.cdn.example.com/vod/1080/index.m3u8?token=1')).toBe('cdn.example.com')
    expect(streamQuality('https://cdn.example.com/vod/film-720p.m3u8')).toBe('720p')
    expect(streamQuality('https://cdn.example.com/vod/master.m3u8')).toBe('')
    expect(streamQuality('https://cdn.example.com/vod/film.4k.mp4')).toBe('2160p')
    expect(streamLabel('https://cdn.example.com/vod/film-720p.m3u8')).toBe('cdn.example.com · 720p')
    expect(streamLabel('https://cdn.example.com/vod/master.m3u8')).toBe('cdn.example.com')
  })

  test('groups a server directory as one stream', () => {
    const master = 'https://cdn.example.com/vod/index.m3u8'
    const variant = 'https://cdn.example.com/vod/720p.m3u8'
    const other = 'https://mirror.example.com/vod/index.m3u8'
    expect(streamGroup(master)).toBe(streamGroup(variant))
    expect(streamGroup(master)).not.toBe(streamGroup(other))
  })

  test('keeps the master over variants and the best quality otherwise', () => {
    const master = { url: 'https://cdn.example.com/vod/index.m3u8' }
    const variant = { url: 'https://cdn.example.com/vod/720p.m3u8' }
    const high = { url: 'https://cdn.example.com/vod/1080p.m3u8' }
    expect(preferStream(master, variant)).toBe(master)
    expect(preferStream(variant, high)).toBe(high)
    expect(preferStream(high, variant)).toBe(high)
    expect(preferStream(master, master)).toBe(master)
  })
})
