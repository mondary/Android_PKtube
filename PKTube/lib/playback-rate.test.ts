import { describe, expect, it } from 'bun:test'
import { formatPlaybackRate, normalizePlaybackRate, playbackRates } from './playback-rate'

describe('playback rates', () => {
  it('offers four steps from normal speed to double speed', () => {
    expect(playbackRates).toEqual([1, 1.25, 1.5, 1.75, 2])
  })

  it('moves retired slow and fast speeds to the closest offered speed', () => {
    expect(normalizePlaybackRate(0.5)).toBe(1)
    expect(normalizePlaybackRate(3)).toBe(2)
    expect(normalizePlaybackRate(1.5)).toBe(1.5)
  })

  it('keeps a rate picked between two offered speeds', () => {
    expect(normalizePlaybackRate(1.15)).toBe(1.15)
    expect(normalizePlaybackRate(1.027)).toBe(1.027)
  })

  it('formats rates without trailing zeros', () => {
    expect(formatPlaybackRate(1)).toBe('1x')
    expect(formatPlaybackRate(1.25)).toBe('1.25x')
    expect(formatPlaybackRate(1.013)).toBe('1.013x')
  })
})
