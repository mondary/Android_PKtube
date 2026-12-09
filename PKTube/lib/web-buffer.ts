/** Clamp real buffered ranges to the media duration, without filling gaps. */
export function bufferedRanges(value: unknown, duration: number): [number, number][] {
  if (!Array.isArray(value) || !Number.isFinite(duration) || duration <= 0) return []
  return value.flatMap((range): [number, number][] => {
    if (!Array.isArray(range) || range.length !== 2 ||
        typeof range[0] !== 'number' || typeof range[1] !== 'number' ||
        !Number.isFinite(range[0]) || !Number.isFinite(range[1])) return []
    const start = Math.max(0, Math.min(duration, range[0]))
    const end = Math.max(0, Math.min(duration, range[1]))
    return end > start ? [[start, end]] : []
  })
}
