import { describe, expect, it } from 'bun:test'
import { normalizeServiceNavigationMode, normalizeStickerEdge } from './service-navigation'

describe('service navigation settings', () => {
  it('keeps supported modes and falls back to the existing floating button', () => {
    expect(normalizeServiceNavigationMode('stickers')).toBe('stickers')
    expect(normalizeServiceNavigationMode('cards')).toBe('tinder')
    for (const mode of ['stage', 'tinder', 'timeMachine'] as const) {
      expect(normalizeServiceNavigationMode(mode)).toBe(mode)
    }
    expect(normalizeServiceNavigationMode('bad')).toBe('floating')
    expect(normalizeServiceNavigationMode(undefined)).toBe('floating')
  })

  it('accepts each edge and defaults to the bottom', () => {
    for (const edge of ['top', 'bottom', 'left', 'right'] as const) expect(normalizeStickerEdge(edge)).toBe(edge)
    expect(normalizeStickerEdge(null)).toBe('bottom')
  })
})
