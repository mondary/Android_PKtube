/* YouTube links carry a playback position as `t`: plain seconds (`142`),
 * seconds with a suffix (`142s`) or a compound time (`2m22s`, `1h05m30s`). */

const TIMECODE = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i

export function parseTimecode(value: string | null | undefined): number {
  if (!value) return 0
  const raw = value.trim()
  if (!raw) return 0
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.floor(Number(raw))
  const match = raw.match(TIMECODE)
  if (!match || (!match[1] && !match[2] && !match[3])) return 0
  const [, hours, minutes, seconds] = match
  return (Number(hours) || 0) * 3600 + (Number(minutes) || 0) * 60 + (Number(seconds) || 0)
}

export function formatTimecode(value: number): string {
  const total = Math.max(0, Math.floor(value || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (part: number) => String(part).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}

export function getTimecode(url: string): number {
  try {
    return parseTimecode(new URL(url).searchParams.get('t'))
  } catch {
    return 0
  }
}

export function withoutTimecode(url: string): string {
  try {
    const next = new URL(url)
    next.searchParams.delete('t')
    return next.href
  } catch {
    return url
  }
}

export function withTimecode(url: string, seconds: number): string {
  try {
    const next = new URL(url)
    next.searchParams.set('t', `${Math.max(0, Math.floor(seconds || 0))}s`)
    return next.href
  } catch {
    return url
  }
}
