import { describe, expect, it } from 'bun:test'
import {
  gestureKindAt,
  gestureSeekSeconds,
  gestureSideAt,
  sanitizeGestureBrightnessSide,
  sanitizeGestureZoneWidth,
} from './gesture-zones'

describe('gesture zones', () => {
  it('keeps only the offered widths and defaults to 40 %', () => {
    expect(sanitizeGestureZoneWidth(undefined)).toBe(40)
    expect(sanitizeGestureZoneWidth(30)).toBe(30)
    expect(sanitizeGestureZoneWidth(50)).toBe(50)
    expect(sanitizeGestureZoneWidth(10)).toBe(40)
    expect(sanitizeGestureZoneWidth('50')).toBe(50)
  })

  it('leaves the middle of the screen without a gesture', () => {
    expect(gestureSideAt(10, 1000, 40)).toBe('left')
    expect(gestureSideAt(399, 1000, 40)).toBe('left')
    expect(gestureSideAt(400, 1000, 40)).toBeNull()
    expect(gestureSideAt(500, 1000, 40)).toBeNull()
    expect(gestureSideAt(600, 1000, 40)).toBeNull()
    expect(gestureSideAt(601, 1000, 40)).toBe('right')
  })

  it('follows the configured width', () => {
    expect(gestureSideAt(310, 1000, 30)).toBeNull()
    expect(gestureSideAt(310, 1000, 50)).toBe('left')
    expect(gestureSideAt(690, 1000, 50)).toBe('right')
  })

  it('assigns brightness to the chosen side and volume to the other', () => {
    expect(gestureKindAt('left', 'left')).toBe('brightness')
    expect(gestureKindAt('right', 'left')).toBe('volume')
    expect(gestureKindAt('left', 'right')).toBe('volume')
    expect(gestureKindAt('right', 'right')).toBe('brightness')
    expect(sanitizeGestureBrightnessSide('right')).toBe('right')
    expect(sanitizeGestureBrightnessSide(undefined)).toBe('left')
  })

  it('keeps rewind on the left and forward on the right whatever the actions', () => {
    expect(gestureSeekSeconds('left')).toBe(-10)
    expect(gestureSeekSeconds('right')).toBe(10)
  })
})
