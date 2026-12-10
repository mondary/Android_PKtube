export type GestureSide = 'left' | 'right'
export type GestureKind = 'brightness' | 'volume'

// Width of each active side zone, as a percentage of the screen. The middle
// keeps the player's own taps and swipes.
export const gestureZoneWidths = [30, 40, 50]

export function sanitizeGestureZoneWidth(value: unknown) {
  const width = Number(value)
  return gestureZoneWidths.includes(width) ? width : 40
}

export function sanitizeGestureBrightnessSide(value: unknown): GestureSide {
  return value === 'right' ? 'right' : 'left'
}

export function gestureSideAt(x: number, viewportWidth: number, zoneWidth: unknown): GestureSide | null {
  if (!Number.isFinite(x) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return null
  }
  const width = sanitizeGestureZoneWidth(zoneWidth) / 100
  if (x < viewportWidth * width) return 'left'
  if (x > viewportWidth * (1 - width)) return 'right'
  return null
}

export function gestureKindAt(side: GestureSide, brightnessSide: GestureSide): GestureKind {
  return side === brightnessSide ? 'brightness' : 'volume'
}

// The double-tap direction follows the side of the screen, not the action
// assigned to it: left always rewinds, right always skips forward.
export function gestureSeekSeconds(side: GestureSide) {
  return side === 'left' ? -10 : 10
}
