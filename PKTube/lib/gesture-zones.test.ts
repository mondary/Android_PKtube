import { describe, expect, it } from 'bun:test'
import {
  gestureKindAt,
  gestureSeekSeconds,
  gestureSideAt,
  sanitizeGestureActions,
  sanitizeGestureAction,
  sanitizeGestureZonePair,
  sanitizeGestureZones,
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
})
