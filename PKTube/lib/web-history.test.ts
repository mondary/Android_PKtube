import { describe, expect, test } from 'bun:test'
import {
  formatStreamTime,
  isResumable,
  parseWebStreamHistory,
  removeWebStream,
  streamAge,
  streamRecordKey,
  upsertWebStream,
  type WebStreamRecord,
} from './web-history'
import { sameStreamPage } from './web-streams'

const record = (overrides: Partial<WebStreamRecord> = {}): WebStreamRecord => {
  const base: WebStreamRecord = {
    key: '',
    pageUrl: 'https://site.example/film',
    pageTitle: 'Un film',
    streamUrl: 'https://cdn.example.com/vod/index.m3u8',
    streamLabel: 'cdn.example.com',
    referer: 'https://site.example/film',
    userAgent: '',
    positionMs: 10 * 60_000,
    durationMs: 90 * 60_000,
    updatedAt: 1000,
    ...overrides,
  }
  // The key always follows the page and the stream it was built from.
  base.key = streamRecordKey(base.pageUrl, base.streamUrl)
  return base
}

describe('stream history', () => {
  test('reads a saved list and drops what cannot be played again', () => {
    const parsed = parseWebStreamHistory(JSON.stringify([
      record(),
      { ...record(), pageUrl: 'about:blank', streamUrl: 'https://cdn.example.com/vod/index.m3u8' },
      { ...record(), key: 'ignored', pageTitle: 'Le même film', updatedAt: 2000 },
      'junk',
      null,
    ]))
    // The same page and host is one line: the newest wins.
    expect(parsed).toHaveLength(1)
    expect(parsed[0].pageTitle).toBe('Le même film')
    expect(parsed[0].key).toBe(streamRecordKey('https://site.example/film', 'https://cdn.example.com/vod/index.m3u8'))
    expect(parseWebStreamHistory('not json')).toEqual([])
    expect(parseWebStreamHistory(null)).toEqual([])
  })

  test('a stream played again moves up with its new position instead of piling up', () => {
    const first = record()
    const second = record({ pageUrl: 'https://site.example/autre', updatedAt: 2000 })
    let list = upsertWebStream([first, second], { ...second, positionMs: 20 * 60_000, updatedAt: 3000 })
    expect(list.map((item) => item.pageUrl)).toEqual(['https://site.example/autre', 'https://site.example/film'])
    expect(list[0].positionMs).toBe(20 * 60_000)
    list = upsertWebStream(list, { ...first, positionMs: 40 * 60_000, updatedAt: 4000 })
    expect(list).toHaveLength(2)
    expect(list[0].positionMs).toBe(40 * 60_000)
    expect(removeWebStream(list, first.key).map((item) => item.pageUrl)).toEqual(['https://site.example/autre'])
  })

  test('offers to resume only a film that was started and not finished', () => {
    expect(isResumable(record())).toBe(true)
    expect(isResumable(record({ positionMs: 5_000 }))).toBe(false)
    // The last 3 % of a long film counts as watched.
    expect(isResumable(record({ positionMs: 88 * 60_000 }))).toBe(false)
    expect(isResumable(record({ positionMs: 89 * 60_000 }))).toBe(false)
    expect(isResumable(record({ durationMs: 0 }))).toBe(false)
    // A short one keeps a half-minute margin.
    expect(isResumable(record({ durationMs: 120_000, positionMs: 100_000 }))).toBe(false)
    expect(isResumable(record({ durationMs: 120_000, positionMs: 60_000 }))).toBe(true)
  })

  test('formats a position for a list line', () => {
    expect(formatStreamTime(0)).toBe('0:00')
    expect(formatStreamTime(65_000)).toBe('1:05')
    expect(formatStreamTime(3_725_000)).toBe('1:02:05')
  })

  test('tells how long ago a stream was watched', () => {
    const now = 10_000_000
    expect(streamAge(now - 20_000, now)).toEqual({ unit: 'now' })
    expect(streamAge(now - 5 * 60_000, now)).toEqual({ unit: 'minute', count: 5 })
    expect(streamAge(now - 3 * 3_600_000, now)).toEqual({ unit: 'hour', count: 3 })
    expect(streamAge(now - 2 * 86_400_000, now)).toEqual({ unit: 'day', count: 2 })
    // A clock that went backwards still reads as recent.
    expect(streamAge(now + 60_000, now)).toEqual({ unit: 'now' })
  })
})

describe('sameStreamPage', () => {
  test('recognises a page again despite tracking parameters and www', () => {
    expect(sameStreamPage('https://www.site.example/film-12?utm_source=x', 'https://site.example/film-12/')).toBe(true)
    expect(sameStreamPage('https://site.example/film-12#player', 'https://site.example/film-12?b=2&a=1')).toBe(true)
    expect(sameStreamPage('https://site.example/film-12?a=2&b=1', 'https://site.example/film-12?b=1&a=2')).toBe(true)
  })
  test('keeps two films apart', () => {
    expect(sameStreamPage('https://site.example/film-12', 'https://site.example/film-13')).toBe(false)
    expect(sameStreamPage('https://site.example/watch?id=12', 'https://site.example/watch?id=13')).toBe(false)
    expect(sameStreamPage('https://site.example/film-12', 'https://mirror.example/film-12')).toBe(false)
    expect(sameStreamPage('', 'https://site.example/film-12')).toBe(false)
  })
})
