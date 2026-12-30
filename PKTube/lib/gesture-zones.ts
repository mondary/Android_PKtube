export type GestureSide = 'left' | 'right'
export type GestureKind = 'brightness' | 'volume'
/** What a side zone does: an action, or nothing. The middle never gestures. */
export type GestureAction = 'brightness' | 'volume' | 'none'

// Widths of the legacy single-width setting, kept for migrating old installs.
export const gestureZoneWidths = [30, 40, 50]
// Each side zone and the inert middle keep at least this much of the screen.
export const GESTURE_ZONE_MIN = 10
export const GESTURE_SIDE_MAX = 80
// At 1x, crossing the whole volume/brightness range takes a quarter of the
// player height. The user's multiplier scales that distance, so a short swipe
// can move the HUD slider faster without losing the fine control at low speed.
export const GESTURE_TRAVEL_PER_RANGE = 0.25
// A symmetric scale around the old behaviour: dividing by 4 is the finest,
// multiplying by 4 crosses the whole range with a very short swipe.
export const gestureSensitivityChoices = [0.25, 1 / 3, 0.5, 1, 2, 3, 4] as const
export const gestureSensitivityLabels = ['÷4', '÷3', '÷2', '1×', '2×', '3×', '4×'] as const
export const GESTURE_SENSITIVITY_DEFAULT = 2

/** Where the readout of a gesture appears, on YouTube and in the stream player
 * alike: the stream player's square, the columns YouTube shows beside the
 * finger, or a horizontal pill under the player's toolbar. */
export type GestureHudStyle = 'center' | 'sides' | 'top'
export const gestureHudStyles: readonly GestureHudStyle[] = ['center', 'sides', 'top']

// Touches this close to a screen edge belong to Android, not to the player:
// the back gesture along the sides, the status and navigation bars above and
// below. Everywhere else the side zones cover the whole height.
export const GESTURE_EDGE_X_PX = 32
export const GESTURE_EDGE_Y_PX = 24
// A drag becomes a gesture once it has gone this far without heading sideways.
export const GESTURE_START_PX = 7
export const GESTURE_VERTICAL_DOMINANCE = 1.2

/** The timeline of YouTube's player, in its current and former markups. A
 * touch on it scrubs: it belongs to the player, whatever zone or picture it
 * sits over. The mobile player mounts it beside its control bars, not inside
 * them, so the control bars alone cannot vouch for it. */
export const PLAYER_TIMELINE_SELECTOR = [
  '[role="slider"]',
  '.ytPlayerProgressBarHost',
  '.ytChapteredProgressBarHost',
  '.ytp-progress-bar',
  '.ytp-progress-list',
  '.ytm-progress-bar',
  '.progress-bar-line',
  '.progress-bar-background',
  '.progress-bar',
].join(', ')

export type GestureZones = {
  /** Where the left zone ends, as a percent of the screen width. */
  leftEnd: number
  /** Where the right zone starts, as a percent of the screen width. */
  rightStart: number
  leftAction: GestureAction
  rightAction: GestureAction
}

export function sanitizeGestureAction(value: unknown): GestureAction {
  if (value === 'volume') return 'volume'
  if (value === 'none') return 'none'
  return 'brightness'
}

const clampPercent = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.round(Math.max(min, Math.min(max, value))) : min

/** Sides never overlap: the left zone stops before the right one starts. */
export function sanitizeGestureZonePair(leftEnd: unknown, rightStart: unknown) {
  const left = clampPercent(Number(leftEnd), GESTURE_ZONE_MIN, GESTURE_SIDE_MAX)
  const right = clampPercent(Number(rightStart), left + GESTURE_ZONE_MIN, 100 - GESTURE_ZONE_MIN)
  return { leftEnd: left, rightStart: right }
}

/** One action per side: assigning a taken action swaps the two sides. */
export function sanitizeGestureActions(left: unknown, right: unknown) {
  const leftAction = sanitizeGestureAction(left)
  let rightAction = sanitizeGestureAction(right)
  if (leftAction !== 'none' && leftAction === rightAction) {
    rightAction = leftAction === 'brightness' ? 'volume' : 'brightness'
  }
  return { leftAction, rightAction }
}

/** Old installs stored one width for both sides and which side had brightness. */
export function sanitizeGestureZones(raw: Record<string, unknown>): GestureZones {
  const legacyWidth = Number(raw.gestureZoneWidth)
  const hasWidth = gestureZoneWidths.includes(legacyWidth)
  const pair = sanitizeGestureZonePair(
    hasPair(raw) ? raw.gestureLeftEnd : hasWidth ? legacyWidth : 40,
    hasPair(raw) ? raw.gestureRightStart : hasWidth ? 100 - legacyWidth : 60,
  )
  const hasActions = raw.gestureLeftAction != null || raw.gestureRightAction != null
  const legacyLeftIsBrightness = raw.gestureBrightnessSide !== 'right'
  const actions = sanitizeGestureActions(
    hasActions ? raw.gestureLeftAction : legacyLeftIsBrightness ? 'brightness' : 'volume',
    hasActions ? raw.gestureRightAction : legacyLeftIsBrightness ? 'volume' : 'brightness',
  )
  return { ...pair, ...actions }
}

/** A stored multiplier snaps to one of the choices, so old or hand-edited
 * values can never make a gesture unusable. */
export function sanitizeGestureSensitivity(value: unknown): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return GESTURE_SENSITIVITY_DEFAULT
  return gestureSensitivityChoices.reduce((best, choice) =>
    Math.abs(choice - number) < Math.abs(best - number) ? choice : best,
  )
}

/** A vertical drag in pixels, as a fraction of the full HUD range (1 = the
 * whole range). Multiply by the range's step count to get the new value. */
export function gestureValueDelta(pixels: number, viewportHeight: number, sensitivity: number): number {
  if (!Number.isFinite(pixels) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0
  return (pixels / (viewportHeight * GESTURE_TRAVEL_PER_RANGE)) * sanitizeGestureSensitivity(sensitivity)
}

/** Any other stored value falls back to the square. */
export function sanitizeGestureHud(value: unknown): GestureHudStyle {
  return value === 'sides' || value === 'top' ? value : 'center'
}

const hasPair = (raw: Record<string, unknown>) =>
  raw.gestureLeftEnd != null || raw.gestureRightStart != null

/** The zone a touch lands in; the inert middle returns null. */
export function gestureSideAt(
  x: number,
  viewportWidth: number,
  leftEnd: number,
  rightStart: number,
): GestureSide | null {
  if (!Number.isFinite(x) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return null
  }
  if (x < viewportWidth * (leftEnd / 100)) return 'left'
  if (x > viewportWidth * (rightStart / 100)) return 'right'
  return null
}

/** The action a side performs; a side set to none has no gesture at all. */
export function gestureKindAt(
  side: GestureSide,
  leftAction: GestureAction,
  rightAction: GestureAction,
): GestureKind | null {
  const action = side === 'left' ? leftAction : rightAction
  return action === 'none' ? null : action
}

export type GestureTarget = { kind: GestureKind; side: GestureSide }

/** The brightness or volume gesture a touch starts, if any. Both players ask
 * this, so a swipe means the same thing in YouTube and in the stream player.
 *
 * Only the screen edges stay out of the zones. The bands that used to spare the
 * top and bottom of the screen handed a downward swipe back to the player, and
 * lowering the volume or the brightness is a downward swipe: on YouTube it left
 * fullscreen instead.
 */
export function gestureTargetAt(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  zones: GestureZones,
): GestureTarget | null {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return null
  if (y < GESTURE_EDGE_Y_PX || y > viewportHeight - GESTURE_EDGE_Y_PX) return null
  if (x < GESTURE_EDGE_X_PX || x > viewportWidth - GESTURE_EDGE_X_PX) return null
  const side = gestureSideAt(x, viewportWidth, zones.leftEnd, zones.rightStart)
  if (!side) return null
  const kind = gestureKindAt(side, zones.leftAction, zones.rightAction)
  return kind ? { kind, side } : null
}

/** True once a drag is long enough and heads up or down rather than sideways.
 * Before this the player keeps the touch, so a tap still toggles its controls. */
export function isGestureDrag(dx: number, dy: number): boolean {
  const vertical = Math.abs(dy)
  return vertical >= GESTURE_START_PX && vertical >= Math.abs(dx) * GESTURE_VERTICAL_DOMINANCE
}

/** The double-tap direction follows the side of the screen, not the action
 * assigned to it: left always rewinds, right always skips forward. */
export function gestureSeekSeconds(side: GestureSide) {
  return side === 'left' ? -10 : 10
}
