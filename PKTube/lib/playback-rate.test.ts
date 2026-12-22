import { describe, expect, it } from 'bun:test'
import { formatPlaybackRate, normalizePlaybackRate, playbackRates } from './playback-rate'

describe('playback rates', () => {
  it('offers normal speed up to double speed only', () => {
    expect(playbackRates).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2])
  })

  it('moves retired slow and fast speeds to the closest offered speed', () => {
    expect(normalizePlaybackRate(0.5)).toBe(1)
    expect(normalizePlaybackRate(3)).toBe(2)
    expect(normalizePlaybackRate(1.5)).toBe(1.5)
  })

  it('keeps a rate YouTube picked between two offered speeds', () => {
    expect(normalizePlaybackRate(1.15)).toBe(1.15)
  })

  it('formats rates without trailing zeros', () => {
    expect(formatPlaybackRate(1)).toBe('1x')
    expect(formatPlaybackRate(1.25)).toBe('1.25x')
  })
})
