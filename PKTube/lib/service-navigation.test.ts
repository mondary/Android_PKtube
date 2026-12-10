import { describe, expect, it } from 'bun:test'
import { normalizeServiceNavigationMode, normalizeStickerEdge, snapToEdge } from './service-navigation'

describe('service navigation settings', () => {
  it('keeps supported modes and falls back to the existing floating button', () => {
    expect(normalizeServiceNavigationMode('stickers')).toBe('stickers')
    expect(normalizeServiceNavigationMode('bad')).toBe('floating')
    expect(normalizeServiceNavigationMode(undefined)).toBe('floating')
  })

  it('accepts each edge and defaults to the bottom', () => {
    for (const edge of ['top', 'bottom', 'left', 'right'] as const) expect(normalizeStickerEdge(edge)).toBe(edge)
    expect(normalizeStickerEdge(null)).toBe('bottom')
  })

  it('snaps a button released near an edge back onto it', () => {
    expect(snapToEdge(0.05, 400)).toBe(0)
    expect(snapToEdge(0.95, 400)).toBe(1)
    expect(snapToEdge(0.5, 400)).toBe(0.5)
    expect(snapToEdge(-1, 400)).toBe(0)
    expect(snapToEdge(2, 400)).toBe(1)
  })
})
