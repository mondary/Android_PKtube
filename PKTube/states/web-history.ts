import { observable } from '@legendapp/state'
import {
  clearWebStreamHistoryStorage,
  readWebStreamHistory,
  removeWebStream,
  upsertWebStream,
  writeWebStreamHistory,
  type WebStreamRecord,
} from '@/lib/web-history'

/** Set by "Resume": the page opens, and the stream plays as soon as the page has found it again. */
export type PendingWebResume = {
  key: string
  pageUrl: string
  pageTitle: string
  /** The server directory the stream has to come from. */
  group: string
  /** The address and headers the film was last played with. */
  streamUrl: string
  referer: string
  userAgent: string
  /** Where the film is taken up again; 0 to start over. */
  positionMs: number
  /** How long the film is; 0 when the length never arrived. */
  durationMs: number
  armedAt: number
}

interface Store {
  records: WebStreamRecord[]
}

// The streams the Android player played, newest first. Kept on the device only.
export const webHistory$ = observable<Store>({ records: [] })
export const webResume$ = observable<PendingWebResume | null>(null as PendingWebResume | null)

let loading: Promise<void> | null = null

/** Reads the saved list once; every change waits for it, so nothing overwrites it. */
export function ensureWebHistory(): Promise<void> {
  if (!loading) {
    loading = readWebStreamHistory()
      .then((records) => {
        webHistory$.records.set(records)
      })
      .catch(() => undefined)
  }
  return loading
}

/** Adds a stream, or moves the one that played again to the top with its new position. */
export async function saveWebStreamRecord(record: WebStreamRecord) {
  await ensureWebHistory()
  const records = upsertWebStream(webHistory$.records.peek(), record)
  webHistory$.records.set(records)
  void writeWebStreamHistory(records)
}

export async function removeWebStreamRecord(key: string) {
  await ensureWebHistory()
  const records = removeWebStream(webHistory$.records.peek(), key)
  webHistory$.records.set(records)
  void writeWebStreamHistory(records)
}

export async function clearWebStreamHistory() {
  await ensureWebHistory()
  webHistory$.records.set([])
  void clearWebStreamHistoryStorage()
}
