export type ServiceNavigationMode = 'floating' | 'stickers'
export type StickerEdge = 'top' | 'bottom' | 'left' | 'right'

export function normalizeServiceNavigationMode(value: unknown): ServiceNavigationMode {
  return value === 'stickers' ? 'stickers' : 'floating'
}

export function normalizeStickerEdge(value: unknown): StickerEdge {
  return value === 'top' || value === 'left' || value === 'right' ? value : 'bottom'
}
