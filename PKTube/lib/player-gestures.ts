import { GESTURE_VERTICAL_DOMINANCE } from './gesture-zones'
import { playbackRatesWith } from './playback-rate'

// The two gestures every player shares: the YouTube page, a site's own player
// and the stream player alike (content/gestures-v9.ts, the video detector's
// script and PKVideoPlayer.kt each apply them).

// A sideways drag becomes a speed change once it has clearly headed left or
// right; each further 48 px moves one speed (0.1×), right to go faster.
export const SPEED_DRAG_START_PX = 24
export const SPEED_DRAG_STEP_PX = 48

/** True once a drag is long enough and heads left or right rather than up or down. */
export function isSpeedDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) >= SPEED_DRAG_START_PX && Math.abs(dx) > Math.abs(dy) * GESTURE_VERTICAL_DOMINANCE
}

/** The speeds a drag steps through: PKTube's, with the one the player set spliced in. */
export const speedDragRates = playbackRatesWith

/** The speed a drag has reached: one step for each 48 px, held at either end. */
export function speedDragIndex(rates: readonly number[], from: number, dx: number): number {
  if (!rates.length) return 0
  return Math.min(rates.length - 1, Math.max(0, from + speedDragSteps(dx)))
}

/** Half a step counts, the same way to the left as to the right. */
export function speedDragSteps(dx: number): number {
  return Math.trunc(dx / SPEED_DRAG_STEP_PX + Math.sign(dx) / 2)
}

/** Where a speed sits on the gauge: 0 at the slowest, 100 at the fastest. */
export function speedLevel(rates: readonly number[], rate: number): number {
  const first = rates[0] ?? 1
  const last = rates[rates.length - 1] ?? 1
  return last > first ? Math.round(((rate - first) / (last - first)) * 100) : 0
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
