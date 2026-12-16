import { describe, expect, it } from 'bun:test'
import {
  gestureKindAt,
  gestureSeekSeconds,
  gestureSideAt,
  gestureTargetAt,
  gestureValueDelta,
  isGestureDrag,
  sanitizeGestureActions,
  sanitizeGestureAction,
  sanitizeGestureHud,
  sanitizeGestureSensitivity,
  sanitizeGestureZonePair,
  sanitizeGestureZones,
  type GestureZones,
} from './gesture-zones'

describe('gesture zones', () => {
  it('keeps the sides apart and every zone at least 10 % wide', () => {
    expect(sanitizeGestureZonePair(40, 60)).toEqual({ leftEnd: 40, rightStart: 60 })
    expect(sanitizeGestureZonePair(undefined, undefined)).toEqual({ leftEnd: 10, rightStart: 20 })
    expect(sanitizeGestureZonePair(95, 96)).toEqual({ leftEnd: 80, rightStart: 90 })
    expect(sanitizeGestureZonePair(15, 18)).toEqual({ leftEnd: 15, rightStart: 25 })
  })

  it('splits the screen in three zones with an inert middle', () => {
    expect(gestureSideAt(10, 1000, 40, 60)).toBe('left')
    expect(gestureSideAt(399, 1000, 40, 60)).toBe('left')
    expect(gestureSideAt(400, 1000, 40, 60)).toBeNull()
    expect(gestureSideAt(600, 1000, 40, 60)).toBeNull()
    expect(gestureSideAt(601, 1000, 40, 60)).toBe('right')
    expect(gestureSideAt(250, 1000, 20, 90)).toBeNull()
  })

  it('assigns one action per side, swapping a taken action', () => {
    expect(sanitizeGestureActions('brightness', 'volume')).toEqual({ leftAction: 'brightness', rightAction: 'volume' })
    expect(sanitizeGestureActions('volume', 'brightness')).toEqual({ leftAction: 'volume', rightAction: 'brightness' })
    expect(sanitizeGestureActions('brightness', 'brightness')).toEqual({ leftAction: 'brightness', rightAction: 'volume' })
    expect(sanitizeGestureActions('none', 'none')).toEqual({ leftAction: 'none', rightAction: 'none' })
    expect(sanitizeGestureAction('nope')).toBe('brightness')
    expect(sanitizeGestureAction('none')).toBe('none')
  })

  it('migrates the old width and side settings', () => {
    expect(sanitizeGestureZones({ gestureZoneWidth: 40, gestureBrightnessSide: 'left' })).toEqual({
      leftEnd: 40,
      rightStart: 60,
      leftAction: 'brightness',
      rightAction: 'volume',
    })
    expect(sanitizeGestureZones({ gestureZoneWidth: 30, gestureBrightnessSide: 'right' })).toEqual({
      leftEnd: 30,
      rightStart: 70,
      leftAction: 'volume',
      rightAction: 'brightness',
    })
    expect(sanitizeGestureZones({})).toEqual({
      leftEnd: 40,
      rightStart: 60,
      leftAction: 'brightness',
      rightAction: 'volume',
    })
    // New values win over the legacy ones.
    expect(
      sanitizeGestureZones({ gestureLeftEnd: 20, gestureRightStart: 80, gestureZoneWidth: 50, gestureBrightnessSide: 'right' }),
    ).toEqual({ leftEnd: 20, rightStart: 80, leftAction: 'volume', rightAction: 'brightness' })
  })

  it('a side set to none has no gesture, and left still rewinds', () => {
    expect(gestureKindAt('left', 'none', 'volume')).toBeNull()
    expect(gestureKindAt('right', 'none', 'volume')).toBe('volume')
    expect(gestureSeekSeconds('left')).toBe(-10)
    expect(gestureSeekSeconds('right')).toBe(10)
  })

  it('keeps the side zones over the whole height, clear of the screen edges only', () => {
    const zones: GestureZones = { leftEnd: 40, rightStart: 60, leftAction: 'brightness', rightAction: 'volume' }
    // Bands used to spare the top and bottom of the screen: a swipe down there
    // went back to the player, which left fullscreen on YouTube.
    expect(gestureTargetAt(100, 40, 1000, 400, zones)).toEqual({ kind: 'brightness', side: 'left' })
    expect(gestureTargetAt(100, 350, 1000, 400, zones)).toEqual({ kind: 'brightness', side: 'left' })
    expect(gestureTargetAt(900, 30, 1000, 400, zones)).toEqual({ kind: 'volume', side: 'right' })
    // Android's own gestures keep the edges.
    expect(gestureTargetAt(100, 23, 1000, 400, zones)).toBeNull()
    expect(gestureTargetAt(100, 377, 1000, 400, zones)).toBeNull()
    expect(gestureTargetAt(31, 200, 1000, 400, zones)).toBeNull()
    expect(gestureTargetAt(969, 200, 1000, 400, zones)).toBeNull()
    // The middle and a side without an action still do nothing.
    expect(gestureTargetAt(500, 200, 1000, 400, zones)).toBeNull()
    expect(gestureTargetAt(100, 200, 1000, 400, { ...zones, leftAction: 'none' })).toBeNull()
    expect(gestureTargetAt(100, 200, 1000, 0, zones)).toBeNull()
  })

  it('a drag becomes a gesture once it clearly goes up or down', () => {
    expect(isGestureDrag(0, 7)).toBe(true)
    expect(isGestureDrag(0, -7)).toBe(true)
    expect(isGestureDrag(4, 7)).toBe(true)
    expect(isGestureDrag(0, 6)).toBe(false)
    expect(isGestureDrag(10, 7)).toBe(false)
    expect(isGestureDrag(12, 4)).toBe(false)
  })

  it('keeps the gauge style to the three known ones', () => {
    expect(sanitizeGestureHud('center')).toBe('center')
    expect(sanitizeGestureHud('sides')).toBe('sides')
    expect(sanitizeGestureHud('top')).toBe('top')
    expect(sanitizeGestureHud(undefined)).toBe('center')
    expect(sanitizeGestureHud('nope')).toBe('center')
  })

  it('snaps the slider sensitivity to a usable multiplier', () => {
    expect(sanitizeGestureSensitivity(2)).toBe(2)
    expect(sanitizeGestureSensitivity('3')).toBe(3)
    expect(sanitizeGestureSensitivity(1.7)).toBe(2)
    expect(sanitizeGestureSensitivity(0.42)).toBe(0.5)
    expect(sanitizeGestureSensitivity(0.3)).toBe(1 / 3)
    expect(sanitizeGestureSensitivity(0.25)).toBe(0.25)
    expect(sanitizeGestureSensitivity(4)).toBe(4)
    expect(sanitizeGestureSensitivity(9)).toBe(4)
    expect(sanitizeGestureSensitivity(undefined)).toBe(2)
    expect(sanitizeGestureSensitivity('nope')).toBe(2)
  })

  it('turns a vertical drag into a share of the range', () => {
    // A quarter of the player height crosses the whole range at 1x.
    expect(gestureValueDelta(250, 1000, 1)).toBe(1)
    expect(gestureValueDelta(-250, 1000, 1)).toBe(-1)
    // Double sensitivity needs half the drag, half sensitivity twice the drag.
    expect(gestureValueDelta(125, 1000, 2)).toBe(1)
    expect(gestureValueDelta(500, 1000, 0.5)).toBe(1)
    expect(gestureValueDelta(1000, 1000, 0.25)).toBe(1)
    expect(gestureValueDelta(750, 1000, 1 / 3)).toBe(1)
    expect(gestureValueDelta(10, 0, 2)).toBe(0)
  })
})
