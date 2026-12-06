import { describe, expect, it } from 'bun:test'
import { isDirectMedia, parseWebLibrary } from './web-library'

describe('parseWebLibrary', () => {
  it('reads a plain JSON array of addresses and objects', () => {
    const entries = parseWebLibrary(
      JSON.stringify(['https://a.test/live', { name: 'Film', url: 'https://b.test/watch/1' }]),
    )
    expect(entries).toEqual([
      { name: 'a.test', url: 'https://a.test/live' },
      { name: 'Film', url: 'https://b.test/watch/1' },
    ])
  })

  it('reads the wrapper objects and nested groups', () => {
    const entries = parseWebLibrary(
      JSON.stringify({
        groups: [{ name: 'Cinéma', sites: [{ title: 'Un', link: 'https://c.test/1' }] }],
        streams: [{ name: 'Chaîne', href: 'https://d.test/live.m3u8' }],
      }),
    )
    expect(entries).toEqual([
      { name: 'Un', url: 'https://c.test/1' },
      { name: 'Chaîne', url: 'https://d.test/live.m3u8' },
    ])
  })

  it('reads an M3U playlist and keeps its names', () => {
    const entries = parseWebLibrary(
      ['#EXTM3U', '#EXTINF:-1 tvg-name="TF1",TF1 HD', 'https://e.test/tf1.m3u8', 'https://e.test/fr2.m3u8'].join('\n'),
    )
    expect(entries).toEqual([
      { name: 'TF1 HD', url: 'https://e.test/tf1.m3u8' },
      { name: 'e.test', url: 'https://e.test/fr2.m3u8' },
    ])
  })

  it('ignores unsupported addresses and removes duplicates', () => {
    const entries = parseWebLibrary(
      JSON.stringify(['ftp://nope.test', 'https://f.test/a', 'https://f.test/a', { name: 'Relatif', url: '/x' }]),
    )
    expect(entries).toEqual([{ name: 'f.test', url: 'https://f.test/a' }])
  })

  it('accepts a JSON list copied with typographic quotes', () => {
    expect(parseWebLibrary('[{\u201cname\u201d:\u201cTypo\u201d,\u201curl\u201d:\u201chttps://g.test/x\u201d}]')).toEqual([
      { name: 'Typo', url: 'https://g.test/x' },
    ])
  })

  it('rejects text that carries no usable address', () => {
    expect(parseWebLibrary('just some words')).toEqual([])
    expect(parseWebLibrary('')).toEqual([])
  })
})

describe('isDirectMedia', () => {
  it('recognises the formats the Android player opens', () => {
    expect(isDirectMedia('https://a.test/live/index.m3u8?token=1')).toBe(true)
    expect(isDirectMedia('https://a.test/film.mp4')).toBe(true)
    expect(isDirectMedia('https://a.test/page')).toBe(false)
  })
})
