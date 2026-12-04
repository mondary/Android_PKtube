import { describe, expect, it } from 'bun:test'
import { skipVisibleAd } from './ad-skip-fallback'

describe('ad skip fallback', () => {
  it('only clicks a visible, enabled skip button inside an ad player', () => {
    let clicks = 0
    const button = { disabled: false, getClientRects: () => [1], click: () => clicks++ }
    const player = { querySelector: () => button }
    const doc = { querySelector: () => player } as unknown as Document
    skipVisibleAd(doc, false)
    expect(clicks).toBe(0)
    skipVisibleAd(doc, true)
    expect(clicks).toBe(1)
    button.disabled = true
    skipVisibleAd(doc, true)
    expect(clicks).toBe(1)
    skipVisibleAd({ querySelector: () => null } as unknown as Document, true)
    expect(clicks).toBe(1)
  })
})
