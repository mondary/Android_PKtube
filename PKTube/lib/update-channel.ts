export type UpdateChannel = 'stable' | 'dev'

export function sanitizeUpdateChannel(value: unknown): UpdateChannel {
  return value === 'dev' ? 'dev' : 'stable'
}
