export type ServiceNavigationMode = 'floating' | 'stickers'
export type StickerEdge = 'top' | 'bottom' | 'left' | 'right'

export function normalizeServiceNavigationMode(value: unknown): ServiceNavigationMode {
  return value === 'stickers' ? 'stickers' : 'floating'
}

export function normalizeStickerEdge(value: unknown): StickerEdge {
  return value === 'top' || value === 'left' || value === 'right' ? value : 'bottom'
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
