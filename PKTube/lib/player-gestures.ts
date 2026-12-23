import { GESTURE_VERTICAL_DOMINANCE } from './gesture-zones'

// The two gestures every player shares: the YouTube page, a site's own player
// and the stream player alike (content/gestures-v9.ts, the video detector's
// script and PKVideoPlayer.kt each apply them).

// A sideways drag becomes a speed change once it has clearly headed left or
// right, then follows the finger: 48 px for 0.1×, to the nearest 0.001×.
// The buttons keep the steps of playbackRates; the drag is not bound to them.
export const SPEED_DRAG_START_PX = 24
export const SPEED_DRAG_RANGE_PX = 480

/** True once a drag is long enough and heads left or right rather than up or down. */
export function isSpeedDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) >= SPEED_DRAG_START_PX && Math.abs(dx) > Math.abs(dy) * GESTURE_VERTICAL_DOMINANCE
}

/** The speed a drag has reached from the one it started at, held between 1× and 2×. */
export function speedDragRate(from: number, dx: number): number {
  // The recognition distance is a dead zone, not a jump in speed.
  const travel = Math.sign(dx) * Math.max(0, Math.abs(dx) - SPEED_DRAG_START_PX)
  const rate = Math.round(from * 1000 + (travel / SPEED_DRAG_RANGE_PX) * 1000) / 1000
  return Math.min(2, Math.max(1, rate))
}

/** Where a speed sits on the gauge: 0 at 1×, 100 at 2×. */
export function speedLevel(rate: number): number {
  return Math.round((Math.min(2, Math.max(1, rate)) - 1) * 100)
}

/** "1.5×", with the decimal sign the player's other labels use. */
export function formatSpeed(rate: number, decimal = '.') {
  return `${String(rate).replace('.', decimal)}×`
}

/** The picture's zoom level: 0 shows it whole, 100 fills the screen. */
export function clampZoomLevel(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
}

/**
 * Doubling the distance between the fingers crosses the whole zoom range, and
 * so does halving it: from "filling the screen" back to "whole picture" with
 * one pinch. Following the fingers, the level retraces any move that goes back.
 */
export function createPinchZoom() {
  let span = 0
  let level = 0
  return {
    start(startSpan: number, startLevel: number) {
      span = startSpan > 0 ? startSpan : 0
      level = clampZoomLevel(startLevel)
    },
    move(nextSpan: number) {
      if (!(span > 0) || !(nextSpan > 0)) return level
      // Measured from the last position: at either end, reversing moves the picture back at once.
      level = clampZoomLevel(level + 100 * Math.log2(nextSpan / span))
      span = nextSpan
      return level
    },
  }
}
