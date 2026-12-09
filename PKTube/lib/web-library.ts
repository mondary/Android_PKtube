/**
 * A hosted list of addresses (JSON or M3U), imported from PK Vidéocaster. The
 * entries only live on this device: they are never compiled into the app, sent
 * to the page scripts or included in a sync payload.
 */
export type LibraryEntry = { name: string; url: string }

const MAX_ENTRIES = 500

const asUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    new URL(trimmed)
    return trimmed
  } catch {
    return null
  }
}

const nameFromUrl = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const label = (value: unknown, url: string) => {
  if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 80)
  return nameFromUrl(url)
}

const collect = (input: unknown, out: LibraryEntry[], depth = 0) => {
  if (depth > 4 || out.length >= MAX_ENTRIES) return
  if (Array.isArray(input)) {
    for (const item of input) collect(item, out, depth + 1)
    return
  }
  if (typeof input === 'string') {
    const url = asUrl(input)
    if (url) out.push({ name: nameFromUrl(url), url })
    return
  }
  if (!input || typeof input !== 'object') return
  const record = input as Record<string, unknown>
  const url = asUrl(record.url) ?? asUrl(record.link) ?? asUrl(record.href) ?? asUrl(record.src)
  if (url) {
    out.push({ name: label(record.name ?? record.title ?? record.label, url), url })
    return
  }
  // Common wrappers: { sites: [...] }, { streams: [...] }, { groups: [{ sites: [...] }] }.
  // The document order is kept so the imported list reads like the source.
  const wrappers = new Set(['sites', 'streams', 'items', 'channels', 'urls', 'links', 'groups', 'list', 'data'])
  for (const [key, value] of Object.entries(record)) {
    if (wrappers.has(key)) collect(value, out, depth + 1)
  }
}

const parseM3u = (text: string): LibraryEntry[] => {
  const out: LibraryEntry[] = []
  let pending = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#EXTINF')) {
      const name = line.slice(line.lastIndexOf(',') + 1).trim()
      const attribute = /(?:tvg-name|tvg-id)="([^"]+)"/i.exec(line)?.[1] ?? ''
      pending = name || attribute
      continue
    }
    if (line.startsWith('#')) continue
    const url = asUrl(line)
    if (url) {
      out.push({ name: pending || nameFromUrl(url), url })
      pending = ''
    }
  }
  return out
}

const finish = (entries: LibraryEntry[]): LibraryEntry[] => {
  const seen = new Set<string>()
  const out: LibraryEntry[] = []
  for (const entry of entries) {
    if (seen.has(entry.url) || out.length >= MAX_ENTRIES) continue
    seen.add(entry.url)
    out.push(entry)
  }
  return out
}

/** JSON (array or the usual wrappers) or an M3U playlist, as text. */
export function parseWebLibrary(text: string): LibraryEntry[] {
  // A list copied from a chat or a document often carries typographic quotes,
  // which JSON.parse rejects even though the content is valid.
  const trimmed = text.trim().replace(/[\u201c\u201d]/g, '"')
  if (!trimmed) return []
  if (trimmed.startsWith('#EXTM3U') || trimmed.startsWith('#EXTINF')) {
    return finish(parseM3u(trimmed))
  }
  try {
    const parsed = JSON.parse(trimmed)
    const entries: LibraryEntry[] = []
    collect(parsed, entries)
    if (entries.length) return finish(entries)
  } catch {
    // A playlist served without its header: keep the URL lines it contains.
    if (/^https?:\/\//im.test(trimmed)) return finish(parseM3u(trimmed))
  }
  return []
}

const isAddress = (value: string) => /^https?:\/\/\S+$/i.test(value.trim()) && !value.includes('\n')

/**
 * A URL to download, or the list itself when the user pasted it. A hosted file
 * is the normal case: it can be updated without shipping a new APK.
 */
export async function loadWebLibrary(value: string): Promise<{ entries: LibraryEntry[]; source: string }> {
  const input = value.trim()
  if (!input) throw new Error('empty')
  if (!isAddress(input)) {
    const entries = parseWebLibrary(input)
    if (!entries.length) throw new Error('unreadable')
    return { entries, source: '' }
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 20_000) : null
  try {
    const response = await fetch(input, {
      headers: { Accept: 'application/json, application/x-mpegURL, audio/x-mpegurl, text/plain, */*' },
      signal: controller?.signal,
    })
    if (!response.ok) throw new Error(`http ${response.status}`)
    const entries = parseWebLibrary(await response.text())
    if (!entries.length) throw new Error('unreadable')
    return { entries, source: input }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'network')
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** A direct media file: the Android player can open it without a page around it. */
export const isDirectMedia = (url: string) =>
  /\.(m3u8|mpd|mp4|m4v|webm|mov|mkv|flv|avi|m4a|mp3|aac|ogg|opus|wav)(?:[?#]|$)/i.test(url)
