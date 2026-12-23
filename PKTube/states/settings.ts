import { observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import { isAndroid } from '@/lib/utils'
import { normalizeI18nLanguage, type SupportedI18nLanguage } from '@/lib/i18n'
import type { DownloadPreset } from '@/lib/download-format'
import {
  GESTURE_SENSITIVITY_DEFAULT,
  sanitizeGestureHud,
  sanitizeGestureSensitivity,
  sanitizeGestureZones,
  type GestureAction,
  type GestureHudStyle,
} from '@/lib/gesture-zones'
import { normalizePlaybackRate } from '@/lib/playback-rate'
import { sanitizeStreamBufferMinutes, sanitizeStreamCacheMb, sanitizeStreamPrefetchMinutes } from '@/lib/stream-cache'
import { sanitizeUpdateChannel, type UpdateChannel } from '@/lib/update-channel'
import { sanitizeWebServices, type OptionalWebService } from '@/lib/web-services'
import { normalizeWebFabColor } from '@/lib/web-fab-color'
import { normalizeServiceMenuLayout, type ServiceMenuLayout } from '@/lib/service-navigation'
import {
  defaultToolbarButtonOrder,
  sanitizeToolbarButtonOrder,
  sanitizeToolbarMenuButtons,
  type MenuToolbarButtonId,
  type ToolbarButtonId,
} from '@/lib/toolbar-buttons'

export type FavoriteSite = { name: string; url: string }

const PAPADUSTREAM: FavoriteSite = { name: 'PapaduStream', url: 'https://papadustreami.quest/' }

// The streaming sites the browser home starts with. Services themselves live
// in the floating menu; these are shortcuts the user asked to keep.
export const STREAM_SITES: FavoriteSite[] = [
  { name: 'CinePulse', url: 'https://cinepulse.live/' },
  { name: 'Coflix', url: 'https://coflix.gold/' },
  { name: 'Coflix', url: 'https://coflix.mom/' },
  { name: 'FStream', url: 'https://fstream.info/' },
  { name: 'FS3', url: 'https://fs3.site/' },
  { name: 'Purstream', url: 'https://purstream.wiki/' },
  { name: 'Purstream Eat', url: 'https://purstream.eat/' },
  { name: 'Senpai Stream', url: 'https://senpai-stream.center/' },
  { name: 'Senpai Wiki', url: 'https://senpai-wiki.com/' },
  { name: 'Zagziv', url: 'https://zagziv.com/' },
  PAPADUSTREAM,
]

export const defaultFavoriteSites: FavoriteSite[] = STREAM_SITES

export type PkMark = 'badge' | 'whiskey'

export interface SettingsSnapshot {
  language: SupportedI18nLanguage | null
  home: 'yt' | 'yt-music'

  autoHideHeader: boolean
  autoHideSidebar: boolean
  doubleTapToToggleHeader: boolean
  translateComments: boolean
  translationTargetLanguage: string | null
  hideToolbarWhenScrolled: boolean
  headerPosition: 'top' | 'bottom'
  feedsEnabled: boolean
  feedNotificationsEnabled: boolean
  // Community posts are scraped from each channel's Posts tab, so they are opt-in.
  feedPosts: boolean
  hideShorts: boolean
  hideShortsInNavbar: boolean
  watchLaterTab: boolean
  watchLaterSwipe: boolean
  gesturesV9: boolean
  // How many minutes of a detected stream stay buffered ahead in the native
  // player, and how much of it is also kept on disk (0 = off).
  streamBufferMinutes: number
  streamCacheMb: number
  /** Watched minutes before a progressive stream downloads fully in the background; 0 = off. */
  streamPrefetchMinutes: number
  /** Stable only sees validated releases; Dev also sees pre-releases. */
  updateChannel: UpdateChannel
  // The fullscreen player splits in three vertical zones: the sides gesture,
  // the middle stays free for the player's own taps. leftEnd/rightStart are
  // the zone bounds in percent of the screen width. YouTube and the stream
  // player (PK Vidéocaster) read the same zones.
  gestureLeftEnd: number
  gestureRightStart: number
  gestureLeftAction: GestureAction
  gestureRightAction: GestureAction
  /** Multiplier applied to the vertical drag of the volume/brightness HUD. */
  gestureSensitivity: number
  /** Where the gesture readout appears: a centre square, side gauges, or a pill
   * at the top. Named for the stream player that first had it; YouTube and the
   * stream player now follow it together. */
  streamGestureHud: GestureHudStyle
  streamSpeedMode: 'cycle' | 'all'
  streamShowQuality: boolean
  streamShowZoom: boolean
  fullscreenToolbarV9: boolean
  cadrageV2: boolean
  // One-time migration flag: 2026.12.7 turns every PK option on once, then the
  // user's own toggles win on the next launch.
  pkOptionsV2: boolean
  // 2026.12.9 hides the pinned-script puzzle button once; the native Watch
  // Later button replaces the old user script.
  pkOptionsV3: boolean
  // PK Vidéocaster: the user's favourite sites, shown on the browser home.
  favoriteSites: FavoriteSite[]
  // 2026.12.30 drops the five service shortcuts the home used to preload.
  pkHomeSitesV1: boolean
  // 2026.12.37 adds the streaming shortcuts once, without undoing a removal.
  pkStreamSitesV1: boolean
  // 2026.12.64 adds the streaming sites the user asked for, same one-time rule.
  pkStreamSitesV2: boolean
  // 2026.12.155 adds PapaduStream once; a site removed later stays removed.
  pkStreamSitesV3: boolean
  // Pages saved from the PK Vidéocaster address bar.
  webBookmarks: FavoriteSite[]
  webServices: OptionalWebService[]
  // 2026.12.179 hides X, Instagram and Facebook once; only an explicit
  // activation in Settings shows them again.
  pkWebServicesV1: boolean
  /** Colour of the floating service button; null keeps the default indigo. */
  webFabColor: string | null
  /** The floating button unfolds its services in an arc, or in a dock along its edge. */
  webServiceMenuLayout: ServiceMenuLayout
  // 2026.12.11 reduces the header to History and Watch Later once, turns
  // Picture-in-Picture on, then the user's own toolbar toggles win again.
  pkToolbarV1: boolean
  pkMiniPlayerV1: boolean
  hideMixPlaylist: boolean
  keepHistory: boolean
  replaceWatchNavigation: boolean
  forceLandscape: boolean
  autoFullscreenOnRotate: boolean
  miniPlayer: boolean
  // Where the mini player was last dropped, as fractions of the room it can
  // move in, so it lands in the same spot after a rotation or resize.
  miniPlayerPosition: { x: number; y: number }
  pictureInPicture: boolean
  preferH264: boolean
  clickbaitThumbnail: 'default' | 'hq1' | 'hq2' | 'hq3'
  playbackRate: number
  playbackQuality: string
  // How the Android player fits the picture: whole frame, cropped, or stretched.
  // Zoom of the Android player, 0 (whole picture) to 100 (cropped to cover).
  playerZoom: number
  // Framing of the site player's own controls (PK Vidéocaster overlay).
  playerResizeMode: 'fit' | 'zoom' | 'fill'
  disableAutoplay: boolean
  restoreOnStart: boolean
  pullToRefreshEnabled: boolean
  sponsorBlock: boolean
  blockAds: boolean
  discordPresence: boolean
  showDislikes: boolean
  showOriginalVideoTitle: boolean
  useSystemCaptionStyle: boolean
  showBackButtonInHeader: boolean
  showForwardButtonInHeader: boolean
  showHomeButtonInHeader: boolean
  showSwitchHomeButtonInHeader: boolean
  showVideocasterButtonInHeader: boolean
  showHistoryButtonInHeader: boolean
  showReloadButtonInHeader: boolean
  showPlaybackSpeedControl: boolean
  showPlaybackQualityControl: boolean
  showSleepTimerButtonInHeader: boolean
  showWatchLaterButtonInHeader: boolean
  showStarButtonInHeader: boolean
  showQueueButtonInHeader: boolean
  showScriptsButtonInHeader: boolean
  // Order of the leading toolbar buttons (Android), and the ⋮ menu entries shown there.
  toolbarButtonOrder: ToolbarButtonId[]
  toolbarMenuButtons: MenuToolbarButtonId[]
  showMediaNotificationPrevButton: boolean
  showMediaNotificationNextButton: boolean
  showMediaNotificationRewindButton: boolean
  showMediaNotificationForwardButton: boolean
  showMediaNotificationSpeedButton: boolean
  showMediaNotificationCloseButton: boolean
  // 2026.12.44 draws the like (car included) and keeps the speed button on.
  showMediaNotificationLikeButton: boolean
  pkMediaButtonsV1: boolean
  userAgent: string
  desktopMode: boolean
  desktopModeYT: boolean
  defaultZoom: number
  // 2026.12.171 draws the app in dark mode once, to spare the battery; an
  // explicit theme is kept, and the next choice wins again.
  pkDarkThemeV1: boolean
  theme: null | 'dark' | 'light'
  // Darkens web content that does not provide its own dark theme, through the
  // WebView algorithmic darkening. Only effective while the app theme is dark.
  forceWebDarkMode: boolean
  pkMark: PkMark
  dynamicColor: boolean
  proxyEnabled: boolean
  proxyType: 'http' | 'socks'
  proxyHost: string
  proxyPort: string
}

interface Store extends SettingsSnapshot {
  // Kept out of SettingsSnapshot on purpose: an imported library never reaches
  // the page scripts, the sync payload or a backup.
  webFabPosition: { x: number; y: number }
  // Where the cast bubble was last dropped, as fractions of the room it can move in.
  castBubblePosition: { x: number; y: number }
  // The remote stays black even on phones set to light or system mode.
  castRemoteLight: boolean
  castPreferFrench: boolean
  webLibrary: FavoriteSite[]
  webLibrarySource: string
  // Credentials stay on this device; snapshots used by sync/backups omit them.
  proxyUsername: string
  proxyPassword: string
  downloadPath: string
  downloadUseCookies: boolean
  downloadPresets: DownloadPreset[]
  lastYtDlpUpdate: number
  setLanguage: (language: SupportedI18nLanguage | null) => void
  isYTMusic: () => boolean
}

const clampFraction = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback

/* Earlier versions only snapped to corners; carry that choice over. */
const getMiniPlayerPosition = (value: Partial<Store> | undefined): SettingsSnapshot['miniPlayerPosition'] => {
  const corner = (value as { miniPlayerCorner?: unknown } | undefined)?.miniPlayerCorner
  const fallback = {
    x: typeof corner === 'string' && corner.endsWith('left') ? 0 : 1,
    y: typeof corner === 'string' && corner.startsWith('top') ? 0 : 1,
  }
  const position = value?.miniPlayerPosition
  return {
    x: clampFraction(position?.x, fallback.x),
    y: clampFraction(position?.y, fallback.y),
  }
}

export const normalizeSettings = <T extends Partial<SettingsSnapshot> | undefined>(data: T) => {
  if (!data) {
    return data
  }
  data.language = normalizeI18nLanguage(data.language)
  data.webServices = sanitizeWebServices(data.webServices)
  data.webFabColor = normalizeWebFabColor(data.webFabColor)
  data.webServiceMenuLayout = normalizeServiceMenuLayout(data.webServiceMenuLayout)
  data.webBookmarks = Array.isArray(data.webBookmarks)
    ? data.webBookmarks.filter(
        (site) => site && typeof site.name === 'string' && typeof site.url === 'string',
      )
    : []
  if (typeof data.forceLandscape !== 'boolean') {
    data.forceLandscape = false
  }
  if (typeof data.autoFullscreenOnRotate !== 'boolean') {
    data.autoFullscreenOnRotate = true
  }
  if (data.headerPosition !== 'bottom') {
    data.headerPosition = 'top'
  }
  if (typeof data.showHomeButtonInHeader !== 'boolean') {
    data.showHomeButtonInHeader = false
  }
  if (typeof data.showHistoryButtonInHeader !== 'boolean') {
    data.showHistoryButtonInHeader = true
  }
  if (typeof data.showSwitchHomeButtonInHeader !== 'boolean') {
    data.showSwitchHomeButtonInHeader = true
  }
  if (typeof data.showVideocasterButtonInHeader !== 'boolean') {
    data.showVideocasterButtonInHeader = true
  }
  if (typeof data.showBackButtonInHeader !== 'boolean') {
    data.showBackButtonInHeader = false
  }
  if (typeof data.showForwardButtonInHeader !== 'boolean') {
    data.showForwardButtonInHeader = false
  }
  if (typeof data.showReloadButtonInHeader !== 'boolean') {
    data.showReloadButtonInHeader = false
  }
  if (typeof data.playbackQuality !== 'string') {
    data.playbackQuality = 'auto'
  }
  if (typeof data.playbackRate === 'number') {
    data.playbackRate = normalizePlaybackRate(data.playbackRate)
  }
  const zones = sanitizeGestureZones(data as Record<string, unknown>)
  data.gestureLeftEnd = zones.leftEnd
  data.gestureRightStart = zones.rightStart
  data.gestureLeftAction = zones.leftAction
  data.gestureRightAction = zones.rightAction
  data.gestureSensitivity = sanitizeGestureSensitivity(data.gestureSensitivity)
  data.streamGestureHud = sanitizeGestureHud(data.streamGestureHud)
  data.streamSpeedMode = data.streamSpeedMode === 'all' ? 'all' : 'cycle'
  if (typeof data.streamShowQuality !== 'boolean') data.streamShowQuality = true
  if (typeof data.streamShowZoom !== 'boolean') data.streamShowZoom = true
  data.streamBufferMinutes = sanitizeStreamBufferMinutes(data.streamBufferMinutes)
  data.streamCacheMb = sanitizeStreamCacheMb(data.streamCacheMb)
  data.streamPrefetchMinutes = sanitizeStreamPrefetchMinutes(data.streamPrefetchMinutes)
  data.updateChannel = sanitizeUpdateChannel(data.updateChannel)
  if (typeof data.disableAutoplay !== 'boolean') {
    data.disableAutoplay = false
  }
  if (typeof data.showPlaybackQualityControl !== 'boolean') {
    data.showPlaybackQualityControl = false
  }
  if (typeof data.showSleepTimerButtonInHeader !== 'boolean') {
    data.showSleepTimerButtonInHeader = false
  }
  if (typeof data.showStarButtonInHeader !== 'boolean') {
    data.showStarButtonInHeader = false
  }
  if (typeof data.showQueueButtonInHeader !== 'boolean') {
    data.showQueueButtonInHeader = false
  }
  if (typeof data.showWatchLaterButtonInHeader !== 'boolean') {
    data.showWatchLaterButtonInHeader = true
  }
  if (typeof data.showScriptsButtonInHeader !== 'boolean') {
    data.showScriptsButtonInHeader = true
  }
  data.toolbarButtonOrder = sanitizeToolbarButtonOrder(data.toolbarButtonOrder)
  data.toolbarMenuButtons = sanitizeToolbarMenuButtons(data.toolbarMenuButtons)
  // 2026.12.11: the header keeps only History and Watch Later, and
  // Picture-in-Picture is on by default. Once the flag is stored, the user's
  // own toolbar toggles win on every later launch.
  if (!data.pkToolbarV1) {
    data.pkToolbarV1 = true
    data.showHistoryButtonInHeader = true
    data.showWatchLaterButtonInHeader = true
    data.showStarButtonInHeader = false
    data.showQueueButtonInHeader = false
    data.pictureInPicture = true
  }
  if (typeof data.showMediaNotificationPrevButton !== 'boolean') {
    data.showMediaNotificationPrevButton = true
  }
  if (typeof data.showMediaNotificationNextButton !== 'boolean') {
    data.showMediaNotificationNextButton = true
  }
  if (typeof data.showMediaNotificationRewindButton !== 'boolean') {
    data.showMediaNotificationRewindButton = true
  }
  if (typeof data.showMediaNotificationForwardButton !== 'boolean') {
    data.showMediaNotificationForwardButton = true
  }
  if (typeof data.showMediaNotificationSpeedButton !== 'boolean') {
    data.showMediaNotificationSpeedButton = true
  }
  if (typeof data.showMediaNotificationCloseButton !== 'boolean') {
    data.showMediaNotificationCloseButton = false
  }
  if (typeof data.showMediaNotificationLikeButton !== 'boolean') {
    data.showMediaNotificationLikeButton = true
  }
  // The car gained a speed button and a like button: both were unreachable
  // before (they had no settings screen), so switch them on once. A later
  // change made on purpose is kept.
  if (!(data as { pkMediaButtonsV1?: boolean }).pkMediaButtonsV1) {
    const stores = data as unknown as Store
    stores.pkMediaButtonsV1 = true
    stores.showMediaNotificationSpeedButton = true
    stores.showMediaNotificationLikeButton = true
  }
  if (typeof data.blockAds !== 'boolean') {
    data.blockAds = true
  }
  if (typeof data.discordPresence !== 'boolean') {
    data.discordPresence = false
  }
  if (typeof data.showDislikes !== 'boolean') {
    data.showDislikes = false
  }
  if (typeof data.showOriginalVideoTitle !== 'boolean') {
    data.showOriginalVideoTitle = false
  }
  if (typeof data.useSystemCaptionStyle !== 'boolean') {
    data.useSystemCaptionStyle = false
  }
  if (typeof data.autoHideSidebar !== 'boolean') {
    data.autoHideSidebar = false
  }
  if (typeof data.doubleTapToToggleHeader !== 'boolean') {
    data.doubleTapToToggleHeader = false
  }
  if (typeof data.translateComments !== 'boolean') {
    data.translateComments = false
  }
  if (typeof data.translationTargetLanguage !== 'string' || !data.translationTargetLanguage.trim()) {
    data.translationTargetLanguage = null
  }
  if (typeof data.pullToRefreshEnabled !== 'boolean') {
    data.pullToRefreshEnabled = true
  }
  if (typeof data.replaceWatchNavigation !== 'boolean') {
    data.replaceWatchNavigation = false
  }
  if (typeof data.miniPlayer !== 'boolean') {
    data.miniPlayer = false
  }
  // Enable the in-app mini player once on Android; later user choices win.
  if (!data.pkMiniPlayerV1) {
    if (isAndroid) data.miniPlayer = true
    data.pkMiniPlayerV1 = true
  }
  // The five services moved to the floating button; their automatic shortcuts
  // on the browser home only took the room the user's own sites need.
  const legacyServices = ['m.youtube.com', 'music.youtube.com', 'x.com', 'www.instagram.com', 'www.facebook.com']
  if (!(data as { pkHomeSitesV1?: boolean }).pkHomeSitesV1) {
    const stores = data as unknown as Store
    stores.pkHomeSitesV1 = true
    stores.favoriteSites = (data.favoriteSites ?? []).filter((site) => {
      try {
        return !legacyServices.includes(new URL(site.url).hostname)
      } catch {
        return true
      }
    })
  }
  if (!(data as { pkStreamSitesV1?: boolean }).pkStreamSitesV1) {
    const stores = data as unknown as Store
    stores.pkStreamSitesV1 = true
    const current = Array.isArray(data.favoriteSites) ? data.favoriteSites : []
    const hosts = new Set(
      current.flatMap((site) => {
        try {
          return [new URL(site.url).hostname.replace(/^www\./, '')]
        } catch {
          return []
        }
      }),
    )
    stores.favoriteSites = [
      ...current,
      ...STREAM_SITES.filter((site) => !hosts.has(new URL(site.url).hostname)),
    ]
  }
  // 2026.12.64: the streaming sites the user asked for join once, and a site
  // removed later stays removed.
  if (!(data as { pkStreamSitesV2?: boolean }).pkStreamSitesV2) {
    const stores = data as unknown as Store
    stores.pkStreamSitesV2 = true
    const current = Array.isArray(data.favoriteSites) ? data.favoriteSites : []
    const hosts = new Set(
      current.flatMap((site) => {
        try {
          return [new URL(site.url).hostname.replace(/^www\./, '')]
        } catch {
          return []
        }
      }),
    )
    stores.favoriteSites = [
      ...current,
      ...STREAM_SITES.filter((site) => !hosts.has(new URL(site.url).hostname.replace(/^www\./, ''))),
    ]
  }
  // 2026.12.155: PapaduStream joins once, and only it: a site the user
  // removed after an earlier migration stays removed.
  if (!(data as { pkStreamSitesV3?: boolean }).pkStreamSitesV3) {
    const stores = data as unknown as Store
    stores.pkStreamSitesV3 = true
    const current = Array.isArray(data.favoriteSites) ? data.favoriteSites : []
    const present = current.some((site) => {
      try {
        return new URL(site.url).hostname.replace(/^www\./, '') === 'papadustreami.quest'
      } catch {
        return false
      }
    })
    stores.favoriteSites = present ? current : [...current, PAPADUSTREAM]
  }
  const store = data as unknown as Store
  store.webFabPosition = {
    x: clampFraction(store.webFabPosition?.x, 1),
    y: clampFraction(store.webFabPosition?.y, 1),
  }
  store.webLibrary = Array.isArray(store.webLibrary)
    ? store.webLibrary.filter((site) => site && typeof site.name === 'string' && typeof site.url === 'string')
    : []
  store.webLibrarySource = typeof store.webLibrarySource === 'string' ? store.webLibrarySource : ''
  // PlayerFrame reads this one straight out of the store and does arithmetic
  // on it, so anything unexpected has to be replaced, not defaulted.
  data.miniPlayerPosition = getMiniPlayerPosition(data)
  delete (data as { miniPlayerCorner?: unknown }).miniPlayerCorner
  if (typeof data.pictureInPicture !== 'boolean') {
    data.pictureInPicture = true
  }
  if (typeof data.proxyEnabled !== 'boolean') {
    data.proxyEnabled = false
  }
  if (data.proxyType !== 'http' && data.proxyType !== 'socks') {
    data.proxyType = 'http'
  }
  if (typeof data.proxyHost !== 'string') {
    data.proxyHost = ''
  }
  if (typeof data.proxyPort !== 'string') {
    data.proxyPort = ''
  }
  if (typeof data.defaultZoom !== 'number') {
    data.defaultZoom = 100
  }
  // 2026.12.171: dark mode becomes the default. Whoever followed the system gets
  // it once; an explicit theme is kept, and the next choice wins again.
  if (!data.pkDarkThemeV1) {
    data.pkDarkThemeV1 = true
    if (data.theme !== 'dark' && data.theme !== 'light') data.theme = 'dark'
  }
  if (!data.pkWebServicesV1) {
    data.pkWebServicesV1 = true
    data.webServices = []
  }
  if (typeof data.forceWebDarkMode !== 'boolean') {
    data.forceWebDarkMode = true
  }
  if (data.pkMark !== 'whiskey' && data.pkMark !== 'badge') {
    data.pkMark = 'badge'
  }
  return data
}

export const getSettingsSnapshot = (value: Partial<Store> | undefined = settings$.get()): SettingsSnapshot => {
  const gestureZones = sanitizeGestureZones(value as Record<string, unknown>)
  return {
  language: normalizeI18nLanguage(value?.language),
  home: value?.home === 'yt-music' ? 'yt-music' : 'yt',

  autoHideHeader: Boolean(value?.autoHideHeader),
  autoHideSidebar: Boolean(value?.autoHideSidebar),
  doubleTapToToggleHeader: Boolean(value?.doubleTapToToggleHeader),
  translateComments: Boolean(value?.translateComments),
  translationTargetLanguage:
    typeof value?.translationTargetLanguage === 'string' && value.translationTargetLanguage.trim()
      ? value.translationTargetLanguage
      : null,
  hideToolbarWhenScrolled: Boolean(value?.hideToolbarWhenScrolled),
  headerPosition: value?.headerPosition === 'bottom' ? 'bottom' : 'top',
  feedsEnabled: typeof value?.feedsEnabled === 'boolean' ? value.feedsEnabled : true,
  feedNotificationsEnabled: Boolean(value?.feedNotificationsEnabled),
  feedPosts: Boolean(value?.feedPosts),
  hideShorts: typeof value?.hideShorts === 'boolean' ? value.hideShorts : true,
  hideShortsInNavbar: Boolean(value?.hideShortsInNavbar),
  watchLaterTab: typeof value?.watchLaterTab === 'boolean' ? value.watchLaterTab : true,
  watchLaterSwipe: value?.pkOptionsV2 ? (typeof value.watchLaterSwipe === 'boolean' ? value.watchLaterSwipe : true) : true,
  gesturesV9: value?.pkOptionsV2 ? (typeof value.gesturesV9 === 'boolean' ? value.gesturesV9 : true) : true,
  streamBufferMinutes: sanitizeStreamBufferMinutes(value?.streamBufferMinutes),
  streamCacheMb: sanitizeStreamCacheMb(value?.streamCacheMb),
  streamPrefetchMinutes: sanitizeStreamPrefetchMinutes(value?.streamPrefetchMinutes),
  updateChannel: sanitizeUpdateChannel(value?.updateChannel),
  gestureLeftEnd: gestureZones.leftEnd,
  gestureRightStart: gestureZones.rightStart,
  gestureLeftAction: gestureZones.leftAction,
  gestureRightAction: gestureZones.rightAction,
  gestureSensitivity: sanitizeGestureSensitivity(value?.gestureSensitivity),
  streamGestureHud: sanitizeGestureHud(value?.streamGestureHud),
  streamSpeedMode: value?.streamSpeedMode === 'all' ? 'all' : 'cycle',
  streamShowQuality: typeof value?.streamShowQuality === 'boolean' ? value.streamShowQuality : true,
  streamShowZoom: typeof value?.streamShowZoom === 'boolean' ? value.streamShowZoom : true,
  fullscreenToolbarV9: value?.pkOptionsV2
    ? typeof value.fullscreenToolbarV9 === 'boolean'
      ? value.fullscreenToolbarV9
      : true
    : true,
  cadrageV2: value?.pkOptionsV2 ? (typeof value.cadrageV2 === 'boolean' ? value.cadrageV2 : true) : true,
  pkOptionsV2: true,
  pkHomeSitesV1: true,
  pkStreamSitesV1: true,
  pkStreamSitesV2: true,
  pkStreamSitesV3: true,
  pkMediaButtonsV1: true,
  pkDarkThemeV1: true,
  hideMixPlaylist: Boolean(value?.hideMixPlaylist),
  keepHistory: typeof value?.keepHistory === 'boolean' ? value.keepHistory : true,
  replaceWatchNavigation: Boolean(value?.replaceWatchNavigation),
  forceLandscape: value?.forceLandscape === true,
  autoFullscreenOnRotate: value?.autoFullscreenOnRotate !== false,
  miniPlayer: typeof value?.miniPlayer === 'boolean' ? value.miniPlayer : isAndroid,
  pkMiniPlayerV1: true,
  miniPlayerPosition: getMiniPlayerPosition(value),
  pictureInPicture: typeof value?.pictureInPicture === 'boolean' ? value.pictureInPicture : true,
  preferH264: Boolean(value?.preferH264),
  clickbaitThumbnail: ['hq1', 'hq2', 'hq3'].includes(value?.clickbaitThumbnail || '')
    ? (value?.clickbaitThumbnail as SettingsSnapshot['clickbaitThumbnail'])
    : 'default',
  playbackRate:
    typeof value?.playbackRate === 'number' ? normalizePlaybackRate(value.playbackRate) : 1,
  playbackQuality: typeof value?.playbackQuality === 'string' ? value.playbackQuality : 'auto',
  playerZoom: typeof value?.playerZoom === 'number' && Number.isFinite(value.playerZoom)
    ? Math.min(100, Math.max(0, Math.round(value.playerZoom)))
    : value?.playerResizeMode === 'zoom' || value?.playerResizeMode === 'fill' ? 100 : 0,
  playerResizeMode: value?.playerResizeMode === 'zoom' || value?.playerResizeMode === 'fill' ? value.playerResizeMode : 'fit',
  disableAutoplay: typeof value?.disableAutoplay === 'boolean' ? value.disableAutoplay : false,
  restoreOnStart: typeof value?.restoreOnStart === 'boolean' ? value.restoreOnStart : false,
  pullToRefreshEnabled: typeof value?.pullToRefreshEnabled === 'boolean' ? value.pullToRefreshEnabled : true,
  sponsorBlock: typeof value?.sponsorBlock === 'boolean' ? value.sponsorBlock : true,
  blockAds: typeof value?.blockAds === 'boolean' ? value.blockAds : true,
  discordPresence: Boolean(value?.discordPresence),
  showDislikes: Boolean(value?.showDislikes),
  showOriginalVideoTitle: Boolean(value?.showOriginalVideoTitle),
  useSystemCaptionStyle: Boolean(value?.useSystemCaptionStyle),
  showBackButtonInHeader: Boolean(value?.showBackButtonInHeader),
  showForwardButtonInHeader: Boolean(value?.showForwardButtonInHeader),
  showHomeButtonInHeader: Boolean(value?.showHomeButtonInHeader),
  showSwitchHomeButtonInHeader:
    typeof value?.showSwitchHomeButtonInHeader === 'boolean' ? value.showSwitchHomeButtonInHeader : true,
  showVideocasterButtonInHeader:
    typeof value?.showVideocasterButtonInHeader === 'boolean' ? value.showVideocasterButtonInHeader : true,
  showHistoryButtonInHeader:
    typeof value?.showHistoryButtonInHeader === 'boolean' ? value.showHistoryButtonInHeader : true,
  showReloadButtonInHeader: Boolean(value?.showReloadButtonInHeader),
  showPlaybackSpeedControl: Boolean(value?.showPlaybackSpeedControl),
  showPlaybackQualityControl: Boolean(value?.showPlaybackQualityControl),
  showSleepTimerButtonInHeader: Boolean(value?.showSleepTimerButtonInHeader),
  showWatchLaterButtonInHeader:
    typeof value?.showWatchLaterButtonInHeader === 'boolean' ? value.showWatchLaterButtonInHeader : true,
  showStarButtonInHeader:
    typeof value?.showStarButtonInHeader === 'boolean' ? value.showStarButtonInHeader : false,
  showQueueButtonInHeader:
    typeof value?.showQueueButtonInHeader === 'boolean' ? value.showQueueButtonInHeader : false,
  showScriptsButtonInHeader:
    value?.pkOptionsV3
      ? typeof value.showScriptsButtonInHeader === 'boolean'
        ? value.showScriptsButtonInHeader
        : true
      : false,
  pkOptionsV3: true,
  pkToolbarV1: true,
  favoriteSites: Array.isArray(value?.favoriteSites)
    ? (value.favoriteSites as FavoriteSite[]).filter(
        (site) => site && typeof site.name === 'string' && typeof site.url === 'string',
      )
    : defaultFavoriteSites,
  webBookmarks: Array.isArray(value?.webBookmarks)
    ? (value.webBookmarks as FavoriteSite[]).filter(
        (site) => site && typeof site.name === 'string' && typeof site.url === 'string',
      )
    : [],
  webServices: sanitizeWebServices(value?.webServices),
  pkWebServicesV1: true,
  webFabColor: normalizeWebFabColor(value?.webFabColor),
  webServiceMenuLayout: normalizeServiceMenuLayout(value?.webServiceMenuLayout),
  toolbarButtonOrder: sanitizeToolbarButtonOrder(value?.toolbarButtonOrder),
  toolbarMenuButtons: sanitizeToolbarMenuButtons(value?.toolbarMenuButtons),
  showMediaNotificationPrevButton:
    typeof value?.showMediaNotificationPrevButton === 'boolean' ? value.showMediaNotificationPrevButton : true,
  showMediaNotificationNextButton:
    typeof value?.showMediaNotificationNextButton === 'boolean' ? value.showMediaNotificationNextButton : true,
  showMediaNotificationRewindButton:
    typeof value?.showMediaNotificationRewindButton === 'boolean' ? value.showMediaNotificationRewindButton : true,
  showMediaNotificationForwardButton:
    typeof value?.showMediaNotificationForwardButton === 'boolean' ? value.showMediaNotificationForwardButton : true,
  showMediaNotificationSpeedButton:
    typeof value?.showMediaNotificationSpeedButton === 'boolean' ? value.showMediaNotificationSpeedButton : true,
  showMediaNotificationCloseButton: Boolean(value?.showMediaNotificationCloseButton),
  showMediaNotificationLikeButton:
    typeof value?.showMediaNotificationLikeButton === 'boolean' ? value.showMediaNotificationLikeButton : true,
  userAgent: typeof value?.userAgent === 'string' ? value.userAgent : '',
  desktopMode: Boolean(value?.desktopMode),
  desktopModeYT: Boolean(value?.desktopModeYT),
  defaultZoom: typeof value?.defaultZoom === 'number' ? value.defaultZoom : 100,
  theme: value?.theme === 'dark' || value?.theme === 'light' || value?.theme === null ? value.theme : 'dark',
  forceWebDarkMode: typeof value?.forceWebDarkMode === 'boolean' ? value.forceWebDarkMode : true,
  pkMark: value?.pkMark === 'whiskey' ? 'whiskey' : 'badge',
  dynamicColor: typeof value?.dynamicColor === 'boolean' ? value.dynamicColor : true,
  proxyEnabled: Boolean(value?.proxyEnabled),
  proxyType: value?.proxyType === 'socks' ? 'socks' : 'http',
  proxyHost: typeof value?.proxyHost === 'string' ? value.proxyHost : '',
  proxyPort: typeof value?.proxyPort === 'string' ? value.proxyPort : '',
  }
}

export const settings$ = observable<Store>({
  language: null,
  setLanguage: (language) => {
    settings$.language.set(normalizeI18nLanguage(language))
  },
  home: 'yt',
  isYTMusic: (): boolean => settings$.home.get() === 'yt-music',

  autoHideHeader: false,
  autoHideSidebar: false,
  doubleTapToToggleHeader: false,
  translateComments: false,
  translationTargetLanguage: null,
  hideToolbarWhenScrolled: false,
  headerPosition: 'top',
  feedsEnabled: true,
  feedNotificationsEnabled: false,
  feedPosts: false,
  hideShorts: true,
  hideShortsInNavbar: false,
  watchLaterTab: true,
  watchLaterSwipe: true,
  gesturesV9: true,
  gestureLeftEnd: 40,
  gestureRightStart: 60,
  gestureLeftAction: 'brightness',
  gestureRightAction: 'volume',
  gestureSensitivity: GESTURE_SENSITIVITY_DEFAULT,
  streamGestureHud: 'center',
  streamSpeedMode: 'cycle',
  streamShowQuality: true,
  streamShowZoom: true,
  streamBufferMinutes: 5,
  streamCacheMb: 0,
  streamPrefetchMinutes: 10,
  updateChannel: 'stable',
  fullscreenToolbarV9: true,
  cadrageV2: true,
  pkOptionsV2: true,
  pkOptionsV3: true,
  pkToolbarV1: true,
  pkMiniPlayerV1: true,
  pkHomeSitesV1: true,
  pkStreamSitesV1: true,
  pkStreamSitesV2: true,
  pkStreamSitesV3: true,
  pkMediaButtonsV1: true,
  favoriteSites: defaultFavoriteSites,
  webBookmarks: [],
  webServices: sanitizeWebServices(undefined),
  pkWebServicesV1: true,
  webFabColor: null,
  webServiceMenuLayout: 'arc',
  webFabPosition: { x: 1, y: 1 },
  castBubblePosition: { x: 0, y: 1 },
  castRemoteLight: false,
  castPreferFrench: true,
  webLibrary: [],
  webLibrarySource: '',
  hideMixPlaylist: false,
  keepHistory: true,
  replaceWatchNavigation: false,
  forceLandscape: false,
  autoFullscreenOnRotate: true,
  miniPlayer: isAndroid,
  miniPlayerPosition: { x: 1, y: 1 },
  pictureInPicture: true,
  preferH264: false,
  clickbaitThumbnail: 'default',
  playbackRate: 1,
  playbackQuality: 'auto',
  playerZoom: 0,
  playerResizeMode: 'fit',
  disableAutoplay: false,
  restoreOnStart: false,
  pullToRefreshEnabled: true,
  sponsorBlock: true,
  blockAds: true,
  discordPresence: false,
  showDislikes: false,
  showOriginalVideoTitle: false,
  useSystemCaptionStyle: false,
  showBackButtonInHeader: false,
  showForwardButtonInHeader: false,
  showHomeButtonInHeader: false,
  showSwitchHomeButtonInHeader: true,
  showVideocasterButtonInHeader: true,
  showHistoryButtonInHeader: true,
  showReloadButtonInHeader: false,
  showPlaybackSpeedControl: false,
  showPlaybackQualityControl: false,
  showSleepTimerButtonInHeader: false,
  showWatchLaterButtonInHeader: true,
  showStarButtonInHeader: false,
  showQueueButtonInHeader: false,
  showScriptsButtonInHeader: true,
  toolbarButtonOrder: defaultToolbarButtonOrder,
  toolbarMenuButtons: [],
  showMediaNotificationPrevButton: true,
  showMediaNotificationNextButton: true,
  showMediaNotificationRewindButton: true,
  showMediaNotificationForwardButton: true,
  showMediaNotificationSpeedButton: true,
  showMediaNotificationCloseButton: false,
  showMediaNotificationLikeButton: true,
  pkDarkThemeV1: true,
  userAgent: '',
  desktopMode: false,
  desktopModeYT: false,
  defaultZoom: 100,
  theme: 'dark',
  forceWebDarkMode: true,
  pkMark: 'badge',
  dynamicColor: true,
  proxyEnabled: false,
  proxyType: 'http',
  proxyHost: '',
  proxyPort: '',
  proxyUsername: '',
  proxyPassword: '',
  downloadPath: '',
  downloadUseCookies: false,
  downloadPresets: [],
  lastYtDlpUpdate: 0,
})

syncObservable(settings$, {
  persist: {
    name: 'settings',
    plugin: ObservablePersistMMKV,
    transform: {
      load: (data: Store) => {
        if (data) {
          data.castBubblePosition = {
            x: clampFraction(data.castBubblePosition?.x, 0),
            y: clampFraction(data.castBubblePosition?.y, 1),
          }
        }
        return normalizeSettings(data)
      },
    },
  },
})

export const ZOOM_PRESETS = [50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300]
