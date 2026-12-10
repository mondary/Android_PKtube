import AsyncStorage from '@react-native-async-storage/async-storage'
import { PermissionsAndroid, Platform } from 'react-native'
import i18next from 'i18next'
import PKWebModule, { type CastResult, type VideoSource } from '@/modules/pk-web'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { isAndroid } from './utils'
import { showToast } from './toast'

export const WEB_HOME = 'https://www.google.com/'
export const VIDEO_RESIZE_MODES = ['fit', 'zoom', 'fill'] as const

export async function playWebStream(sources: VideoSource[], initialIndex = 0) {
  const result = await PKWebModule.playVideo(
    sources,
    initialIndex,
    settings$.playerZoom.peek(),
    settings$.streamBufferMinutes.peek(),
    settings$.streamCacheMb.peek(),
    settings$.streamPrefetchMinutes.peek(),
  )
  if (typeof result.zoom === 'number' && Number.isFinite(result.zoom)) {
    settings$.playerZoom.set(Math.min(100, Math.max(0, Math.round(result.zoom))))
  }
  return result
}

/** Sends a detected stream to a Cast device; the phone player is untouched. */
export async function castWebStream(video: { url: string; title: string }): Promise<CastResult> {
  // Android 16 gates mDNS discovery behind the local network permission.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 36) {
    const request = PermissionsAndroid.request as unknown as (permission: string) => Promise<string>
    const granted = await request('android.permission.ACCESS_LOCAL_NETWORK').catch(() => PermissionsAndroid.RESULTS.DENIED)
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
      showToast(i18next.t('web.castLocalNetwork'))
      return { started: false, reason: 'unavailable' }
    }
  }
  const result = await PKWebModule.castVideo(video.url, video.title)
  if (result.started) {
    showToast(i18next.t(result.reason === 'chooser' ? 'web.castChooseDevice' : 'web.castStarted'))
  } else if (result.reason === 'unsupported') {
    showToast(i18next.t('web.castUnsupported'))
  } else {
    showToast(i18next.t('web.castUnavailable'))
  }
  return result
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
}

/**
 * Leaves the browser for another service. A video the page is still playing
 * follows in the corner mini player; without one the browser simply closes.
 */
export function leaveWebBrowser() {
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
