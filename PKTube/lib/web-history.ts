import AsyncStorage from '@react-native-async-storage/async-storage'
import { streamGroup } from './web-streams'

/**
 * A stream the Android player played: the page it came from, and where it
 * stopped. Kept on the device only, so a film can be taken up again.
 */
export type WebStreamRecord = {
  /** The page and the stream's server directory: one line per film and per host. */
  key: string
  pageUrl: string
  pageTitle: string
  streamUrl: string
  /** "host · 1080p", or the host alone. */
  streamLabel: string
  referer: string
  userAgent: string
  positionMs: number
  /** 0 for a live stream, or when the length never arrived. */
  durationMs: number
  updatedAt: number
}

export const WEB_STREAM_HISTORY_LIMIT = 30
const STORAGE_KEY = 'pktube.web.streamHistory'
// Shorter than this is not worth resuming.
const MIN_RESUME_MS = 15_000

export const streamRecordKey = (pageUrl: string, streamUrl: string) => `${pageUrl}\n${streamGroup(streamUrl)}`

/** m:ss, or h:mm:ss past the hour. */
export function formatStreamTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00'
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`
}

/** What is left of a film is worth resuming; a finished or a live one is not. */
export function isResumable(record: Pick<WebStreamRecord, 'positionMs' | 'durationMs'>): boolean {
  const { positionMs, durationMs } = record
  if (!(durationMs > 0) || !(positionMs >= MIN_RESUME_MS)) return false
  // The last moments (or the last 3 % of a long film) count as watched.
  const margin = Math.max(30_000, Math.round(durationMs * 0.03))
  return positionMs < durationMs - margin
}

const text = (value: unknown, limit: number) => (typeof value === 'string' ? value.slice(0, limit) : '')

/** Reads the saved list, dropping anything an older version or a corrupted write left behind. */
export function parseWebStreamHistory(raw: string | null): WebStreamRecord[] {
  let saved: unknown
  try {
    saved = JSON.parse(raw || '[]')
  } catch {
    return []
  }
  if (!Array.isArray(saved)) return []
  const records: WebStreamRecord[] = []
  for (const item of saved) {
    const entry = item as Partial<WebStreamRecord> | null
    const pageUrl = text(entry?.pageUrl, 2000)
    const streamUrl = text(entry?.streamUrl, 4000)
    if (!/^https?:\/\//i.test(pageUrl) || !/^https?:\/\//i.test(streamUrl)) continue
    const record: WebStreamRecord = {
      key: streamRecordKey(pageUrl, streamUrl),
      pageUrl,
      pageTitle: text(entry?.pageTitle, 160),
      streamUrl,
      streamLabel: text(entry?.streamLabel, 120),
      referer: text(entry?.referer, 2000),
      userAgent: text(entry?.userAgent, 600),
      positionMs: Math.max(0, Math.round(Number(entry?.positionMs) || 0)),
      durationMs: Math.max(0, Math.round(Number(entry?.durationMs) || 0)),
      updatedAt: Number(entry?.updatedAt) || 0,
    }
    records.push(record)
  }
  // A page and a host appear once: the newest line wins.
  const unique = new Map<string, WebStreamRecord>()
  for (const record of records) {
    const known = unique.get(record.key)
    if (!known || record.updatedAt > known.updatedAt) unique.set(record.key, record)
  }
  return [...unique.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, WEB_STREAM_HISTORY_LIMIT)
}

/** Puts a stream first; playing it again moves its line up instead of adding one. */
export function upsertWebStream(records: WebStreamRecord[], record: WebStreamRecord): WebStreamRecord[] {
  return [record, ...records.filter((item) => item.key !== record.key)].slice(0, WEB_STREAM_HISTORY_LIMIT)
}

export function removeWebStream(records: WebStreamRecord[], key: string): WebStreamRecord[] {
  return records.filter((item) => item.key !== key)
}

export async function readWebStreamHistory(): Promise<WebStreamRecord[]> {
  try {
    return parseWebStreamHistory(await AsyncStorage.getItem(STORAGE_KEY))
  } catch {
    return []
  }
}

export function writeWebStreamHistory(records: WebStreamRecord[]): Promise<void> {
  return AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(records)).catch(() => undefined)
}

export function clearWebStreamHistoryStorage(): Promise<void> {
  return AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined)
}

export type StreamAge = { unit: 'now' } | { unit: 'minute' | 'hour' | 'day'; count: number }

/** How long ago a stream was watched, in the coarse unit a list line shows. */
export function streamAge(timestamp: number, now: number = Date.now()): StreamAge {
  const elapsed = Math.max(0, now - timestamp)
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 1) return { unit: 'now' }
  if (minutes < 60) return { unit: 'minute', count: minutes }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return { unit: 'hour', count: hours }
  return { unit: 'day', count: Math.floor(hours / 24) }
}
