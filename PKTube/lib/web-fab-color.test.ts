import { describe, expect, it } from 'bun:test'
import { normalizeWebFabColor } from './web-fab-color'

describe('normalizeWebFabColor', () => {
  it('keeps a valid six-digit hex color in uppercase', () => {
    expect(normalizeWebFabColor('#a1b2c3')).toBe('#A1B2C3')
  })

  it('uses the default for invalid imported values', () => {
    expect(normalizeWebFabColor('red')).toBeNull()
    expect(normalizeWebFabColor('#abc')).toBeNull()
    expect(normalizeWebFabColor('#12345678')).toBeNull()
    expect(normalizeWebFabColor(undefined)).toBeNull()
  })
})
