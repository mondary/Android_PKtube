import { describe, expect, it } from 'bun:test'
import { formatTimecode, getTimecode, parseTimecode, withTimecode, withoutTimecode } from './share-link'

describe('parseTimecode', () => {
  it('reads the notations YouTube accepts', () => {
    expect(parseTimecode('42')).toBe(42)
    expect(parseTimecode('42s')).toBe(42)
    expect(parseTimecode('2m')).toBe(120)
    expect(parseTimecode('2m22s')).toBe(142)
    expect(parseTimecode('1h05m30s')).toBe(3930)
    expect(parseTimecode('1.5')).toBe(1)
  })

  it('survives what is not a timecode', () => {
    for (const value of ['', 'abc', '1x', 'm', '10m20', null, undefined]) {
      expect(parseTimecode(value)).toBe(0)
    }
  })
})

describe('formatTimecode', () => {
  it('writes the position the way a player shows it', () => {
    expect(formatTimecode(0)).toBe('0:00')
    expect(formatTimecode(5)).toBe('0:05')
    expect(formatTimecode(65)).toBe('1:05')
    expect(formatTimecode(3661)).toBe('1:01:01')
    expect(formatTimecode(142.9)).toBe('2:22')
    expect(formatTimecode(-4)).toBe('0:00')
  })
})

describe('share links', () => {
  const video = 'https://www.youtube.com/watch?v=abc123&list=PL1'

  it('adds the current position without losing the rest of the link', () => {
    expect(withTimecode(video, 142)).toBe(
      'https://www.youtube.com/watch?v=abc123&list=PL1&t=142s',
    )
  })

  it('replaces an existing position', () => {
    expect(withTimecode(`${video}&t=12s`, 90)).toBe(
      'https://www.youtube.com/watch?v=abc123&list=PL1&t=90s',
    )
  })

  it('keeps the link clean for the normal video share', () => {
    expect(withoutTimecode(`${video}&t=142s`)).toBe(video)
  })

  it('reads a position from a link', () => {
    expect(getTimecode(`${video}&t=2m22s`)).toBe(142)
    expect(getTimecode(video)).toBe(0)
    expect(getTimecode('not a url')).toBe(0)
  })

  it('leaves a link it cannot parse alone', () => {
    expect(withTimecode('not a url', 12)).toBe('not a url')
    expect(withoutTimecode('not a url')).toBe('not a url')
  })
})
