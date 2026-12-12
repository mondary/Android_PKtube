export const FAB_SIZE = 44
export const FAB_MARGIN = 14

export type StickerEdge = 'top' | 'bottom' | 'left' | 'right'

/** How the floating service button unfolds its services. */
export type ServiceMenuLayout = 'arc' | 'dock'

export interface FabDock {
  edge: StickerEdge
  /** Position along the edge, 0..1. Unused on the perpendicular axis. */
  offset: number
}

export interface DockViewport {
  width: number
  height: number
  top: number
  bottom: number
}

const clampFraction = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

export function normalizeServiceMenuLayout(value: unknown): ServiceMenuLayout {
  return value === 'dock' ? 'dock' : 'arc'
}

/**
 * Turns a free FAB position into the nearest screen edge plus an offset along
 * it. Corners resolve to a side (left/right) so the stack stays predictable.
 */
export function resolveFabDock(position?: { x: number; y: number } | null): FabDock {
  const x = clampFraction(position?.x ?? 1)
  const y = clampFraction(position?.y ?? 1)
  const distances: Record<StickerEdge, number> = {
    left: x,
    right: 1 - x,
    top: y,
    bottom: 1 - y,
  }
  let edge: StickerEdge = 'right'
  let nearest = distances.right
  for (const candidate of ['left', 'top', 'bottom'] as const) {
    if (distances[candidate] < nearest) {
      nearest = distances[candidate]
      edge = candidate
    }
  }
  return { edge, offset: edge === 'left' || edge === 'right' ? y : x }
}

/** The stored free-position shape that represents a dock exactly on its edge. */
export function positionForDock(dock: FabDock): { x: number; y: number } {
  const offset = clampFraction(dock.offset)
  if (dock.edge === 'left') return { x: 0, y: offset }
  if (dock.edge === 'right') return { x: 1, y: offset }
  if (dock.edge === 'top') return { x: offset, y: 0 }
  return { x: offset, y: 1 }
}


/**
 * Angular arc of the expanded service fan: a quarter circle in a corner, a
 * half circle in the middle of an edge, interpolated in between. Angles are in
 * radians with 0 pointing right and positive values pointing down.
 */
export function fabFanArc(dock: FabDock): { center: number; span: number } {
  const middle = 1 - Math.abs(dock.offset - 0.5) * 2
  const span = Math.PI / 2 + (Math.PI / 2) * middle
  const turn = Math.PI - span
  let center: number
  if (dock.edge === 'left') center = (0.5 - dock.offset) * turn
  else if (dock.edge === 'right') center = Math.PI + (dock.offset - 0.5) * turn
  else if (dock.edge === 'top') center = Math.PI / 2 + (dock.offset - 0.5) * turn
  else center = (3 * Math.PI) / 2 + (0.5 - dock.offset) * turn
  return { center, span }
}


/**
 * Radius of the expanded service fan. A corner needs the full quarter-circle
 * radius so seven 44 px buttons do not overlap; the half-circle on an edge has
 * twice the angle, so it can sit much closer to the button.
 */
export function fabFanReach(dock: FabDock, corner = 180, edge = 100): number {
  const middle = 1 - Math.abs(dock.offset - 0.5) * 2
  return corner + (edge - corner) * middle
}

/** Top-left corner of the FAB when it is flush with its dock edge. */
export function fabDockPosition(dock: FabDock, viewport: DockViewport, size: number, margin = 14) {
  const roomX = Math.max(0, viewport.width - size - margin * 2)
  const roomY = Math.max(0, viewport.height - viewport.top - viewport.bottom - size - margin * 2)
  const offset = clampFraction(dock.offset)
  switch (dock.edge) {
    case 'left':
      return { left: margin, top: viewport.top + margin + offset * roomY }
    case 'right':
      return { left: viewport.width - size - margin, top: viewport.top + margin + offset * roomY }
    case 'top':
      return { left: margin + offset * roomX, top: viewport.top + margin }
    default:
      return { left: margin + offset * roomX, top: viewport.top + roomY + margin }
  }
}

/**
 * Room the dock takes when it unfolds beside the FAB. The strip stays on the
 * FAB's edge and opens towards the roomier side of the button, so it never
 * needs a separate grip: the button itself reveals it. It is sized to the room
 * that is actually free, and the caller scrolls the overflow.
 */
export function fabDockStrip(
  dock: FabDock,
  viewport: DockViewport,
  itemSize: number,
  fabSize: number,
  margin = 14,
  gap = 10,
): { left: number; top: number; width: number; height: number; horizontal: boolean; alignEnd: boolean } {
  const fab = fabDockPosition(dock, viewport, fabSize, margin)
  if (dock.edge === 'left' || dock.edge === 'right') {
    const above = Math.max(0, fab.top - gap - margin)
    const below = Math.max(0, viewport.height - viewport.bottom - fab.top - fabSize - gap - margin)
    const openUp = above > below
    return {
      left: dock.edge === 'left' ? margin : viewport.width - itemSize - margin,
      top: openUp ? margin : fab.top + fabSize + gap,
      width: itemSize,
      height: openUp ? above : below,
      horizontal: false,
      // Stickers hug the button, at the end of the strip that faces it.
      alignEnd: openUp,
    }
  }
  const before = Math.max(0, fab.left - gap - margin)
  const after = Math.max(0, viewport.width - fab.left - fabSize - gap - margin)
  const openLeft = before > after
  return {
    left: openLeft ? margin : fab.left + fabSize + gap,
    top: dock.edge === 'top' ? viewport.top + margin : viewport.height - viewport.bottom - itemSize - margin,
    width: openLeft ? before : after,
    height: itemSize,
    horizontal: true,
    alignEnd: openLeft,
  }
}

/**
 * Stacks another floating control along the FAB's edge, away from the FAB.
 * Left/right edges stack vertically; top/bottom edges stack horizontally.
 */
export function fabStackPosition(
  dock: FabDock,
  index: number,
  itemSize: number,
  viewport: DockViewport,
  fabSize: number,
  margin = 14,
  gap = 10,
) {
  const fab = fabDockPosition(dock, viewport, fabSize, margin)
  const step = index * (itemSize + gap)
  const verticalStack = dock.edge === 'left' || dock.edge === 'right'
  if (verticalStack) {
    const centreY = viewport.top + (viewport.height - viewport.top - viewport.bottom) / 2
    const above = fab.top + fabSize / 2 > centreY
    return {
      left: dock.edge === 'left' ? margin : viewport.width - itemSize - margin,
      top: above
        ? fab.top - gap - itemSize - step
        : fab.top + fabSize + gap + step,
    }
  }
  const toRight = fab.left + fabSize / 2 < viewport.width / 2
  return {
    left: toRight
      ? fab.left + fabSize + gap + step
      : fab.left - gap - itemSize - step,
    top: dock.edge === 'top' ? viewport.top + margin : viewport.height - viewport.bottom - itemSize - margin,
  }
}

/**
 * Snaps a dragged button back to an edge when it is released close enough:
 * the screen equivalent of sticking a note back on the side. Values are
 * fractions of the room the button can move in, like the saved FAB position.
 */
export function snapToEdge(value: number, room: number, threshold = 28): number {
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  if (!Number.isFinite(room) || room <= 0) return clamped
  const pixels = clamped * room
  if (pixels <= threshold) return 0
  if (room - pixels <= threshold) return 1
  return clamped
}
