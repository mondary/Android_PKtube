export type ServiceNavigationMode = 'floating' | 'stickers' | 'stage' | 'tinder' | 'timeMachine'
export type StickerEdge = 'top' | 'bottom' | 'left' | 'right'

export function normalizeServiceNavigationMode(value: unknown): ServiceNavigationMode {
  if (value === 'cards') return 'tinder' // Migrate the first card-mode prototype.
  return value === 'stickers' || value === 'stage' || value === 'tinder' || value === 'timeMachine' ? value : 'floating'
}

export function normalizeStickerEdge(value: unknown): StickerEdge {
  return value === 'top' || value === 'left' || value === 'right' ? value : 'bottom'
}
