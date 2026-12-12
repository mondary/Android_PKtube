import { describe, expect, it } from 'bun:test'
import {
  fabDockPosition,
  fabDockStrip,
  fabFanArc,
  fabFanReach,
  fabStackPosition,
  normalizeServiceMenuLayout,
  positionForDock,
  resolveFabDock,
  snapToEdge,
} from './service-navigation'

describe('service navigation settings', () => {
  it('opens an arc unless the dock was chosen', () => {
    expect(normalizeServiceMenuLayout('dock')).toBe('dock')
    expect(normalizeServiceMenuLayout('arc')).toBe('arc')
    expect(normalizeServiceMenuLayout('bad')).toBe('arc')
    expect(normalizeServiceMenuLayout(undefined)).toBe('arc')
  })

  it('snaps a button released near an edge back onto it', () => {
    expect(snapToEdge(0.05, 400)).toBe(0)
    expect(snapToEdge(0.95, 400)).toBe(1)
    expect(snapToEdge(0.5, 400)).toBe(0.5)
    expect(snapToEdge(-1, 400)).toBe(0)
    expect(snapToEdge(2, 400)).toBe(1)
  })

  it('resolves a free position to the nearest edge and keeps its offset', () => {
    expect(resolveFabDock({ x: 0, y: 0.4 })).toEqual({ edge: 'left', offset: 0.4 })
    expect(resolveFabDock({ x: 1, y: 0.7 })).toEqual({ edge: 'right', offset: 0.7 })
    expect(resolveFabDock({ x: 0.3, y: 0 })).toEqual({ edge: 'top', offset: 0.3 })
    expect(resolveFabDock({ x: 0.8, y: 1 })).toEqual({ edge: 'bottom', offset: 0.8 })
    expect(resolveFabDock({ x: 1, y: 1 })).toEqual({ edge: 'right', offset: 1 })
  })

  it('stores a dock exactly on its edge', () => {
    expect(positionForDock({ edge: 'left', offset: 0.25 })).toEqual({ x: 0, y: 0.25 })
    expect(positionForDock({ edge: 'right', offset: 0.75 })).toEqual({ x: 1, y: 0.75 })
    expect(positionForDock({ edge: 'top', offset: 0.25 })).toEqual({ x: 0.25, y: 0 })
    expect(positionForDock({ edge: 'bottom', offset: 0.75 })).toEqual({ x: 0.75, y: 1 })
  })

  it('stacks other controls along the FAB edge', () => {
    const viewport = { width: 400, height: 800, top: 24, bottom: 24 }
    const right = fabDockPosition({ edge: 'right', offset: 1 }, viewport, 44)
    const share = fabStackPosition({ edge: 'right', offset: 1 }, 0, 40, viewport, 44)
    const player = fabStackPosition({ edge: 'right', offset: 1 }, 1, 44, viewport, 44)
    expect(share.left).toBe(400 - 40 - 14)
    expect(player.left).toBe(400 - 44 - 14)
    expect(share.top).toBeLessThan(right.top)
    expect(player.top).toBeLessThan(share.top)

    const bottom = fabDockPosition({ edge: 'bottom', offset: 0 }, viewport, 44)
    const beside = fabStackPosition({ edge: 'bottom', offset: 0 }, 0, 40, viewport, 44)
    expect(beside.top).toBe(800 - 24 - 40 - 14)
    expect(beside.left).toBeGreaterThan(bottom.left + 44)
  })

  it('opens the dock beside the button, towards the roomier side of its edge', () => {
    const viewport = { width: 400, height: 800, top: 0, bottom: 24 }
    const size = 44
    const margin = 14
    const gap = 10

    const rightBottom = fabDockStrip({ edge: 'right', offset: 1 }, viewport, size, size)
    const rightBottomFab = fabDockPosition({ edge: 'right', offset: 1 }, viewport, size)
    expect(rightBottom.horizontal).toBe(false)
    expect(rightBottom.left).toBe(viewport.width - size - margin)
    expect(rightBottom.top + rightBottom.height).toBe(rightBottomFab.top - gap)
    expect(rightBottom.alignEnd).toBe(true)

    const leftTop = fabDockStrip({ edge: 'left', offset: 0 }, viewport, size, size)
    const leftTopFab = fabDockPosition({ edge: 'left', offset: 0 }, viewport, size)
    expect(leftTop.left).toBe(margin)
    expect(leftTop.top).toBe(leftTopFab.top + size + gap)
    expect(leftTop.alignEnd).toBe(false)

    const bottomRight = fabDockStrip({ edge: 'bottom', offset: 1 }, viewport, size, size)
    const bottomRightFab = fabDockPosition({ edge: 'bottom', offset: 1 }, viewport, size)
    expect(bottomRight.horizontal).toBe(true)
    expect(bottomRight.top).toBe(viewport.height - viewport.bottom - size - margin)
    expect(bottomRight.left + bottomRight.width).toBe(bottomRightFab.left - gap)
    expect(bottomRight.alignEnd).toBe(true)

    const topLeft = fabDockStrip({ edge: 'top', offset: 0 }, viewport, size, size)
    expect(topLeft.left).toBe(fabDockPosition({ edge: 'top', offset: 0 }, viewport, size).left + size + gap)
    expect(topLeft.alignEnd).toBe(false)
  })

  it('opens a quarter fan in a corner and a half fan in the middle of an edge', () => {
    const quarter = fabFanArc({ edge: 'right', offset: 0 })
    expect(quarter.span).toBeCloseTo(Math.PI / 2)
    expect(quarter.center).toBeCloseTo((3 * Math.PI) / 4)

    const half = fabFanArc({ edge: 'right', offset: 0.5 })
    expect(half.span).toBeCloseTo(Math.PI)
    expect(half.center).toBeCloseTo(Math.PI)

    const bottom = fabFanArc({ edge: 'bottom', offset: 0.5 })
    expect(bottom.span).toBeCloseTo(Math.PI)
    expect(bottom.center).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('pulls the fan closer to the button on a half-circle edge', () => {
    expect(fabFanReach({ edge: 'right', offset: 0 })).toBe(180)
    expect(fabFanReach({ edge: 'right', offset: 0.5 })).toBe(100)
    expect(fabFanReach({ edge: 'top', offset: 0.5 })).toBe(100)
  })

  it('keeps a bottom dock above the status and navigation spacers', () => {
    const viewport = { width: 400, height: 800, top: 0, bottom: 48 }
    const bottom = fabDockPosition({ edge: 'bottom', offset: 0.5 }, viewport, 44)
    expect(bottom.top).toBe(800 - 48 - 44 - 14)
    expect(bottom.top + 44).toBeLessThanOrEqual(800 - 48)
  })
})
