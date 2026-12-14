import AsyncStorage from '@react-native-async-storage/async-storage'
import { PermissionsAndroid, Platform } from 'react-native'
import i18next from 'i18next'
import PKWebModule, { type CastResult, type VideoPlayerResult, type VideoSource } from '@/modules/pk-web'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { downloads$, failDownload } from '@/states/downloads'
import { isResumable, streamRecordKey, type WebStreamRecord } from './web-history'
import { streamGroup, streamLabel } from './web-streams'
import { streamSaverOrder } from './stream-download'
import { saveWebStreamRecord, webResume$, type PendingWebResume } from '@/states/web-history'
import { armCastWait, cast$, clearCastWait } from '@/states/cast'
import { claimPlayback } from './playback-coordinator'
import { evalWebviewJson } from './webview-json'
import { resolveYouTubeCastInput, type YouTubePlayerCastInfo } from './youtube-cast'
import { isAndroid } from './utils'
import { showToast } from './toast'

export const WEB_HOME = 'https://www.google.com/'
export const VIDEO_RESIZE_MODES = ['fit', 'zoom', 'fill'] as const

// The player's events reach the app through the module's emitter; the type
// of the module varies with the platform, so the emitter is optional here.
type PlayerEvents = {
  addListener?: (eventName: string, listener: (payload: any) => void) => { remove?: () => void }
}
const playerEvents = () => PKWebModule as unknown as PlayerEvents

// True from the moment the Android player opens until it closes, corner
// player included. The page underneath keeps running the whole time.
let nativeStreamOpen = false
// A stream chosen while another one closes must not let the older call mark
// the player as closed once the new one is open.
let streamSession = 0

export const isNativeStreamOpen = () => nativeStreamOpen

// The corner player is dropped in the same place as the app's other mini players.
let miniPositionWatched = false
function watchMiniPosition() {
  const events = playerEvents()
  if (miniPositionWatched || typeof events.addListener !== 'function') return
  miniPositionWatched = true
  events.addListener('playerMiniPosition', (event) => {
    const x = Number(event?.x)
    const y = Number(event?.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    settings$.miniPlayerPosition.set({ x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) })
  })
}

// The download button of the Android player hands its current source back here.
let playerDownloadWatched = false
function watchPlayerDownload() {
  const events = playerEvents()
  if (playerDownloadWatched || typeof events.addListener !== 'function') return
  playerDownloadWatched = true
  events.addListener('playerDownload', (event) => {
    const url = String(event?.url || '')
    if (!/^https?:\/\//i.test(url)) return
    downloadWebStream({
      url,
      title: String(event?.title || event?.label || ''),
      referer: String(event?.referer || ''),
      userAgent: String(event?.userAgent || ''),
      cookies: String(event?.cookies || ''),
    })
  })
}

/**
 * Follows the Android player for one stream: every position it reports is
 * saved, so the film can be taken up again even if the app is killed.
 */
function rememberWebStream(page: { url: string; title: string }, sources: VideoSource[]) {
  let writes = Promise.resolve()
  const remember = (index: number, positionMs: number, durationMs: number) => {
    const source = sources[index]
    if (!source) return
    const record: WebStreamRecord = {
      key: streamRecordKey(page.url, source.url),
      pageUrl: page.url,
      pageTitle: page.title.trim().slice(0, 160) || streamLabel(page.url) || page.url,
      streamUrl: source.url,
      streamLabel: streamLabel(source.url) || source.label || '',
      // The page is opened again for a resume: its cookies stay in the browser.
      referer: source.referer || '',
      userAgent: source.userAgent || '',
      positionMs,
      durationMs,
      updatedAt: Date.now(),
    }
    writes = writes.then(() => saveWebStreamRecord(record)).catch(() => undefined)
  }
  const events = playerEvents()
  const subscription = typeof events.addListener === 'function'
    ? events.addListener('playerProgress', (event) => {
      remember(Number(event?.index) || 0, Number(event?.positionMs) || 0, Number(event?.durationMs) || 0)
    })
    : undefined
  return {
    stop: () => subscription?.remove?.(),
    finish: (result: VideoPlayerResult) => remember(result.index || 0, result.positionMs || 0, result.durationMs || 0),
  }
}

/**
 * Opens a stream in the Android player. `startPositionMs` takes a film up
 * where it stopped; `page` is kept with it, so it can be found again.
 */
export async function playWebStream(
  sources: VideoSource[],
  initialIndex = 0,
  startPositionMs = 0,
  page?: { url: string; title: string },
): Promise<VideoPlayerResult> {
  watchMiniPosition()
  watchPlayerDownload()
  const mini = settings$.miniPlayerPosition.peek()
  const memory = page ? rememberWebStream(page, sources) : undefined
  const session = ++streamSession
  nativeStreamOpen = true
  try {
    const result = await PKWebModule.playVideo(
      sources,
      initialIndex,
      settings$.playerZoom.peek(),
      settings$.streamBufferMinutes.peek(),
      settings$.streamCacheMb.peek(),
      settings$.streamPrefetchMinutes.peek(),
      {
        startPositionMs: Math.max(0, Math.round(startPositionMs)),
        miniX: mini?.x ?? 1,
        miniY: mini?.y ?? 1,
        gestureHud: settings$.streamGestureHud.peek(),
        gestureSensitivity: settings$.gestureSensitivity.peek(),
        speedMode: settings$.streamSpeedMode.peek(),
        showQuality: settings$.streamShowQuality.peek(),
        showZoom: settings$.streamShowZoom.peek(),
        pageTitle: page?.title || '',
      },
    )
    if (typeof result.zoom === 'number' && Number.isFinite(result.zoom)) {
      settings$.playerZoom.set(Math.min(100, Math.max(0, Math.round(result.zoom))))
    }
    // false means the stream never started: there is nothing to remember.
    if (memory && result.started) memory.finish(result)
    return result
  } finally {
    memory?.stop()
    if (streamSession === session) nativeStreamOpen = false
  }
}

/** Opens the page a stream came from and takes the film up where it stopped. */
export function resumeWebStream(record: WebStreamRecord) {
  const pending: PendingWebResume = {
    key: record.key,
    pageUrl: record.pageUrl,
    pageTitle: record.pageTitle,
    group: streamGroup(record.streamUrl),
    streamUrl: record.streamUrl,
    referer: record.referer,
    userAgent: record.userAgent,
    positionMs: isResumable(record) ? record.positionMs : 0,
    durationMs: record.durationMs,
    armedAt: Date.now(),
  }
  webResume$.set(pending)
  openWebBrowser(record.pageUrl)
}

type StreamDownloader = {
  downloadStream?: (url: string, referer: string, userAgent: string, cookies: string) => Promise<{ savedPath: string }>
  downloadStreamDirect?: (
    url: string,
    title: string,
    referer: string,
    userAgent: string,
    cookies: string,
  ) => Promise<{ savedPath: string }>
}

/**
 * Saves a stream detected in the browser. A direct file is buffered first
 * with the player's own headers, so a site that refuses yt-dlp can still be
 * saved once the whole video is on disk; yt-dlp reassembles HLS and DASH and
 * remains the fallback for every stream.
 */
export async function downloadWebStream(video: {
  url: string
  title?: string
  referer?: string
  userAgent?: string
  cookies?: string
}) {
  if (!/^https?:\/\//i.test(video.url)) {
    showToast(i18next.t('web.downloadUnsupported'))
    return
  }
  if (downloads$[video.url].phase.peek() === 'downloading') {
    showToast(i18next.t('web.downloadAlreadyRunning'))
    return
  }
  const native = NouTubeViewModule as StreamDownloader
  const savers = streamSaverOrder(
    video.url,
    typeof native.downloadStreamDirect === 'function',
    typeof native.downloadStream === 'function',
  )
  if (!savers.length) {
    showToast(i18next.t('web.downloadUnsupported'))
    return
  }
  const title = video.title?.trim() || streamLabel(video.url) || video.url
  const referer = video.referer || ''
  const userAgent = video.userAgent || ''
  const cookies = video.cookies || ''
  downloads$[video.url].set({
    url: video.url,
    title,
    phase: 'downloading',
    progress: 0,
    progressLine: '',
    errorMsg: '',
    savedPath: '',
  })
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
      .catch(() => PermissionsAndroid.RESULTS.DENIED)
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) showToast(i18next.t('web.downloadNoNotifications'))
  }
  showToast(i18next.t(savers[0] === 'direct' ? 'web.downloadBuffering' : 'web.downloadPreparing'))
  let savedPath = ''
  let lastError: unknown
  for (const saver of savers) {
    try {
      const result = saver === 'direct'
        ? await native.downloadStreamDirect!(video.url, title, referer, userAgent, cookies)
        : await native.downloadStream!(video.url, referer, userAgent, cookies)
      if (!result?.savedPath) throw new Error('No downloaded file')
      savedPath = result.savedPath
      break
    } catch (error) {
      lastError = error
    }
  }
  if (!savedPath) {
    console.error('stream download failed', lastError)
    failDownload(video.url, i18next.t('web.downloadFailed'))
    showToast(i18next.t('web.downloadFailed'))
    return
  }
  downloads$[video.url].assign({ phase: 'done', progress: 100, savedPath })
  showToast(i18next.t('web.downloadComplete'))
}

async function ensureLocalNetworkPermission(): Promise<boolean> {
  // Android 16 gates mDNS discovery behind the local network permission.
  if (Platform.OS !== 'android' || Number(Platform.Version) < 36) return true
  const request = PermissionsAndroid.request as unknown as (permission: string) => Promise<string>
  const granted = await request('android.permission.ACCESS_LOCAL_NETWORK').catch(() => PermissionsAndroid.RESULTS.DENIED)
  if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
    showToast(i18next.t('web.castLocalNetwork'))
    return false
  }
  return true
}

function reportCastResult(result: CastResult) {
  if (result.started) {
    showToast(i18next.t(result.reason === 'chooser' ? 'web.castChooseDevice' : 'web.castStarted'))
  } else if (result.reason === 'unsupported') {
    showToast(i18next.t('web.castUnsupported'))
  } else {
    showToast(i18next.t('web.castUnavailable'))
  }
}

/** Sends a detected stream to a Cast device; the phone player is untouched. */
export async function castWebStream(
  video: { url: string; title: string },
  options: { positionMs?: number; rate?: number } = {},
): Promise<CastResult> {
  if (!(await ensureLocalNetworkPermission())) {
    return { started: false, reason: 'unavailable' }
  }
  armCastWait(video.url)
  const result = await PKWebModule.castVideo(
    video.url,
    video.title,
    Math.max(0, options.positionMs ?? 0),
    options.rate ?? 1,
  )
  if (!result.started) clearCastWait(video.url)
  reportCastResult(result)
  return result
}

/** Sends a YouTube video directly to a Chromecast device via PKTube's Cast SDK. */
export async function castYouTubeVideo(video: {
  videoId: string
  title?: string
  positionSec?: number
  listId?: string
}): Promise<CastResult> {
  if (!(await ensureLocalNetworkPermission())) {
    return { started: false, reason: 'unavailable' }
  }
  const waitKey = `youtube:${video.videoId}`
  cast$.streams.set([])
  armCastWait(waitKey)
  const result = await PKWebModule.castYouTube(
    video.videoId,
    video.title ?? '',
    Math.max(0, Math.floor(video.positionSec ?? 0)),
    video.listId ?? '',
  )
  if (!result.started) clearCastWait(waitKey)
  reportCastResult(result)
  return result
}

/** Reads the active YouTube video from the WebView, pauses local playback, and casts it natively. */
export async function castActiveYouTubeVideo(webview: any, pageUrl: string): Promise<CastResult> {
  let info: YouTubePlayerCastInfo | null = null
  try {
    info = await evalWebviewJson<YouTubePlayerCastInfo>(
      webview,
      'window.NouTube?.getShareInfo?.() ?? null',
    )
  } catch {
    // webview not ready; fall back to the page URL
  }
  const target = resolveYouTubeCastInput(pageUrl, info)
  if (!target) {
    showToast(i18next.t('web.castUnsupported'))
    return { started: false, reason: 'unsupported' }
  }
  claimPlayback({ kind: 'cast', id: target.videoId })
  try {
    await webview?.executeJavaScript?.('window.NouTube?.pause?.()')
  } catch {
    // local pause is best-effort
  }
  return castYouTubeVideo(target)
}

/** YouTube pages belong to the app's own player, not the Gecko browser. */
export const isYouTubeSite = (url: string) => {
  try {
    const host = new URL(url).hostname
    return host === 'youtube.com' || host.endsWith('.youtube.com')
  } catch {
    return false
  }
}

/** uBlock Origin, installed on first use so the browser blocks ads from the start. */
export const UBLOCK_ORIGIN = {
  id: 'uBlock0@raymondhill.net',
  url: 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi',
}

/** Shown with an install button in the add-on manager. */
export const SUGGESTED_EXTENSIONS = [
  'adguard-adblocker',
  'adblock-plus',
  'ghostery',
  'i-dont-care-about-cookies',
  'sponsorblock',
  'violentmonkey',
  'darkreader',
]

/** SponsorBlock, installed once on the first browser use so YouTube links skip their sponsor segments. */
export const SPONSORBLOCK = {
  id: 'sponsorBlocker@ajay.app',
  url: 'https://addons.mozilla.org/firefox/downloads/latest/sponsorblock/latest.xpi',
}

const DISABLED_KEY = 'pktube.web.disabledExtensions'
const SPONSORBLOCK_DEFAULT_KEY = 'pktube.web.sponsorBlockDefault'
const STORE = 'https://addons.mozilla.org/api/v5/addons'
const STORE_AGENT = 'PKTube/2026.12 (https://github.com/mondary/Android_PKtube)'

export type StoreExtension = {
  slug: string
  guid: string
  name: string
  summary: string
  icon?: string
  users: number
  rating: number
  version: string
  url: string
}

export const webBrowserSupported = isAndroid

export function openWebBrowser(url: string = '', service: string = '') {
  if (!webBrowserSupported) return false
  ui$.webExtensionsOpen.set(false)
  // Asking for a page brings back a browser that had shrunk to its mini player.
  ui$.webMini.set(false)
  ui$.webUrl.set(url)
  ui$.webService.set(service)
  ui$.webHomeOpen.set(!url)
  ui$.webOpen.set(true)
  ui$.webRequest.set(n => n + 1)
  return true
}

export function closeWebBrowser() {
  ui$.webOpen.set(false)
  ui$.webMini.set(false)
  ui$.webExtensionsOpen.set(false)
  // Leaving the browser for good stops its stream, the corner player included.
  if (nativeStreamOpen) void PKWebModule.closeVideo().catch(() => undefined)
}

/**
 * Leaves the browser for another service. A video the page is still playing
 * follows in the corner mini player; without one the browser simply closes.
 */
export function leaveWebBrowser() {
  // The Android player has its own corner player: it does not stack with the page's.
  if (nativeStreamOpen) {
    closeWebBrowser()
    return
  }
  // The corner must show what actually plays, even from another tab.
  const promote = ui$.promoteAudible.peek() as (() => void) | undefined
  promote?.()
  if (ui$.webMiniReady.peek()) ui$.webMini.set(true)
  else closeWebBrowser()
}

const TABS_KEY = 'pktube.web.tabs'

/** What is kept of a tab between launches: its address and title. The page loads again. */
export type SavedWebTab = { id: string; url: string; title: string; service?: string }

export async function readWebTabs(): Promise<{ tabs: SavedWebTab[]; activeUrl: string }> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(TABS_KEY)) || 'null') as { tabs?: unknown; activeUrl?: unknown } | null
    const tabs = Array.isArray(saved?.tabs)
      ? (saved.tabs as unknown[]).filter((tab): tab is SavedWebTab => {
        const item = tab as Partial<SavedWebTab> | null
        return typeof item?.id === 'string' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)
      })
      : []
    return { tabs: tabs.slice(-8), activeUrl: typeof saved?.activeUrl === 'string' ? saved.activeUrl : '' }
  } catch {
    return { tabs: [], activeUrl: '' }
  }
}

/** `activeUrl` is the page that was in front; tabs come back with fresh ids. */
export function writeWebTabs(tabs: SavedWebTab[], activeUrl: string) {
  AsyncStorage.setItem(TABS_KEY, JSON.stringify({ tabs: tabs.slice(-8), activeUrl })).catch(() => undefined)
}

/** An address, a bare domain or plain words to search for. */
export function toWebAddress(input: string) {
  const value = input.trim()
  if (!value) return WEB_HOME
  if (/^https?:\/\//i.test(value)) return value
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(value)) return `https://${value}`
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`
}

export const readDisabledExtensions = async (): Promise<string[]> => {
  try {
    return JSON.parse((await AsyncStorage.getItem(DISABLED_KEY)) || '[]')
  } catch {
    return []
  }
}

export const writeDisabledExtensions = (ids: string[]) =>
  AsyncStorage.setItem(DISABLED_KEY, JSON.stringify(ids))

let adBlockerRequested = false

export async function ensureAdBlocker() {
  if (adBlockerRequested || !webBrowserSupported) return
  adBlockerRequested = true
  try {
    if (await PKWebModule.ensureExtension(UBLOCK_ORIGIN.url, UBLOCK_ORIGIN.id)) {
      showToast(i18next.t('web.adBlockerInstalled'))
    }
  } catch {
    // Offline on first use: the next opening of the browser tries again.
    adBlockerRequested = false
  }
}

let sponsorBlockRequested = false

/**
 * Installs SponsorBlock the first time the browser opens. The marker keeps a
 * deliberate uninstall from being undone on the next launch, unlike uBlock
 * which every install depends on.
 */
export async function ensureSponsorBlock() {
  if (sponsorBlockRequested || !webBrowserSupported) return
  sponsorBlockRequested = true
  try {
    if (await AsyncStorage.getItem(SPONSORBLOCK_DEFAULT_KEY)) return
    if (await PKWebModule.ensureExtension(SPONSORBLOCK.url, SPONSORBLOCK.id)) {
      showToast(i18next.t('web.sponsorBlockInstalled'))
    }
    await AsyncStorage.setItem(SPONSORBLOCK_DEFAULT_KEY, '1')
  } catch {
    // Offline on first use: the next opening of the browser tries again.
    sponsorBlockRequested = false
  }
}

function localized(value: unknown, language: string): string {
  if (typeof value === 'string') return value
  const table = (value ?? {}) as Record<string, string>
  return table[language] ?? table.en ?? Object.values(table)[0] ?? ''
}

function toStoreExtension(addon: any, language: string): StoreExtension | null {
  const version = addon?.current_version
  const file = version?.file ?? version?.files?.find((entry: any) => entry.platform !== 'desktop')
  if (!addon?.slug || !file?.url) return null
  return {
    slug: addon.slug,
    guid: addon.guid ?? '',
    name: localized(addon.name, language),
    summary: localized(addon.summary, language),
    icon: addon.icon_url,
    users: addon.average_daily_users ?? 0,
    rating: addon.ratings?.average ?? 0,
    version: version.version ?? '',
    url: file.url,
  }
}

async function requestStore(path: string, params: Record<string, string>) {
  const query = new URLSearchParams({ app: 'android', type: 'extension', ...params })
  const response = await fetch(`${STORE}/${path}?${query}`, { headers: { 'User-Agent': STORE_AGENT } })
  if (!response.ok) throw new Error(`Add-on store answered ${response.status}`)
  return response.json()
}

const storeLanguage = () => (i18next.language || 'en').split('-')[0].toLowerCase()

/** Everything the add-on store lists for Android, most used first. */
export async function searchExtensions(query: string) {
  const data = await requestStore('search/', { q: query.trim(), sort: 'users', page_size: '30', lang: storeLanguage() })
  const language = storeLanguage()
  return (data.results ?? []).map((addon: any) => toStoreExtension(addon, language)).filter(Boolean)
}

export async function fetchSuggestedExtensions() {
  const language = storeLanguage()
  // The store has no lookup by several slugs at once: one small request each.
  const addons = await Promise.all(
    SUGGESTED_EXTENSIONS.map((slug) => requestStore(`addon/${slug}/`, { lang: language }).catch(() => null)),
  )
  return addons.map((addon) => addon && toStoreExtension(addon, language)).filter(Boolean)
}
