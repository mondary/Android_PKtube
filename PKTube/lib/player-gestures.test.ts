import { describe, expect, test } from 'bun:test'
import { createPinchZoom, formatSpeed, isSpeedDrag, speedDragIndex, speedDragRates, speedDragSteps, speedLevel } from './player-gestures'

describe('speed drag', () => {
  test('waits for a clear sideways move', () => {
    expect(isSpeedDrag(23, 0)).toBe(false)
    expect(isSpeedDrag(24, 0)).toBe(true)
    expect(isSpeedDrag(-40, 3)).toBe(true)
    // As tall as it is wide: the player's drag, not a speed change.
    expect(isSpeedDrag(60, 50)).toBe(false)
    expect(isSpeedDrag(60, 49)).toBe(true)
  })

  test('moves one speed per step, right to go faster, and stops at both ends', () => {
    const rates = speedDragRates(1)
    expect(speedDragIndex(rates, 0, 35)).toBe(0)
    expect(speedDragIndex(rates, 0, 36)).toBe(1)
    expect(speedDragIndex(rates, 0, 1000)).toBe(4)
    expect(speedDragIndex(rates, 4, -36)).toBe(3)
    expect(speedDragIndex(rates, 4, -35)).toBe(4)
    expect(speedDragIndex(rates, 2, -1000)).toBe(0)
    expect(speedDragSteps(107)).toBe(1)
    expect(speedDragSteps(108)).toBe(2)
    expect(speedDragSteps(-107)).toBe(-1)
    expect(speedDragSteps(-108)).toBe(-2)
  })

  test('keeps the speed the page set itself in its list', () => {
    const rates = speedDragRates(1.1)
    expect(rates).toEqual([1, 1.1, 1.25, 1.5, 1.75, 2])
    expect(speedDragIndex(rates, 1, 36)).toBe(2)
    expect(speedLevel(rates, 1.1)).toBe(10)
    expect(speedLevel(speedDragRates(1), 1.5)).toBe(50)
  })

  test('labels the speed with the decimal sign the player uses', () => {
    expect(formatSpeed(1.25, ',')).toBe('1,25×')
    expect(formatSpeed(2)).toBe('2×')
  })
})

describe('pinch zoom', () => {
  test('doubling the distance between the fingers crosses the whole range', () => {
    const zoom = createPinchZoom()
    zoom.start(200, 0)
    expect(zoom.move(300)).toBeCloseTo(58.5, 0)
    expect(zoom.move(400)).toBe(100)
    expect(zoom.move(500)).toBe(100)
  })

  test('halving it goes from filling the screen back to the whole picture', () => {
    const zoom = createPinchZoom()
    zoom.start(200, 100)
    expect(zoom.move(150)).toBeCloseTo(58.5, 0)
    expect(zoom.move(100)).toBe(0)
  })

  test('going back retraces the gesture, and an end reverses at once', () => {
    const zoom = createPinchZoom()
    zoom.start(200, 50)
    expect(zoom.move(150)).toBeCloseTo(8.5, 0)
    expect(zoom.move(200)).toBeCloseTo(50, 0)
    expect(zoom.move(300)).toBe(100)
    expect(zoom.move(200)).toBeCloseTo(41.5, 0)
  })

  test('fingers that touch or vanish leave the level where it is', () => {
    const zoom = createPinchZoom()
    zoom.start(0, 60)
    expect(zoom.move(100)).toBe(60)
    zoom.start(200, 60)
    expect(zoom.move(0)).toBe(60)
  })
})
