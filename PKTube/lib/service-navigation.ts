export type ServiceNavigationMode = 'floating' | 'stickers' | 'cards'
export type StickerEdge = 'top' | 'bottom' | 'left' | 'right'

export function normalizeServiceNavigationMode(value: unknown): ServiceNavigationMode {
  return value === 'stickers' || value === 'cards' ? value : 'floating'
}

export function normalizeStickerEdge(value: unknown): StickerEdge {
  return value === 'top' || value === 'left' || value === 'right' ? value : 'bottom'
}
