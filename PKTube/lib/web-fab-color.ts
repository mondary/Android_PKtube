export const DEFAULT_WEB_FAB_COLOR = '#4338a0'

export const WEB_FAB_COLOR_SWATCHES = [
  { id: 'default', value: null, color: DEFAULT_WEB_FAB_COLOR },
  { id: 'red', value: '#dc2626', color: '#dc2626' },
  { id: 'orange', value: '#ea580c', color: '#ea580c' },
  { id: 'amber', value: '#ca8a04', color: '#ca8a04' },
  { id: 'green', value: '#16a34a', color: '#16a34a' },
  { id: 'teal', value: '#0d9488', color: '#0d9488' },
  { id: 'blue', value: '#2563eb', color: '#2563eb' },
  { id: 'purple', value: '#7c3aed', color: '#7c3aed' },
  { id: 'pink', value: '#db2777', color: '#db2777' },
] as const

export function normalizeWebFabColor(value: unknown): string | null {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) {
    return null
  }
  return value.toUpperCase()
}
