import { event, observable } from '@legendapp/state'
import type { Folder } from './folders'
import type { Bookmark } from './bookmarks'
import { unnormalizeUrl } from '@/lib/url'
import { isAndroid, isWeb } from '@/lib/utils'
import { settings$ } from './settings'
import { mainClient } from '@/lib/main-client'
import { tabs$ } from './tabs'

interface Store {
  url: string
  pageUrl: string

  // Split watch view (Android, opt-in): /watch runs in a second webview that
  // sits on top of the browsing one, so leaving a video keeps the feed exactly
  // where it was and playback survives the trip (see lib/split-view.ts).
  //
  // playerMode is how that second webview is presented: covering the app,
  // shrunk into the corner as the mini player, or out of the way entirely. It
  // is the same live page in all three, so switching never reloads anything.
  playerUrl: string
  playerMode: 'full' | 'mini' | 'hidden'
  browsePageUrl: string
  playerPageUrl: string

  // header
  headerHeight: number
  headerShown: boolean
  // Theme reported by the YouTube page currently in the browsing webview.
  // 'system' until the content script has reported one.
  pageTheme: 'light' | 'dark' | 'system'

  // Android Picture-in-Picture: the app chrome steps aside while the system
  // pins the window to the video (see lib/picture-in-picture.ts).
  pictureInPicture: boolean

  // desktop mode: whether Android runs us on a desktop-class screen, plus the
  // manual desktop-site choice made while it lasts. Both are session state --
  // leaving desktop mode clears the override and the persisted settings apply
  // again.
  systemDesktopMode: boolean
  desktopModeOverride: boolean | undefined

  // modals
  bookmarkModalBookmark: Bookmark | undefined
  bookmarkModalMode: 'default' | 'feed'
  moveBookmarkModalBookmark: Bookmark | undefined
  embedVideoId: string
  feedModalOpen: boolean
  folderModalFolder: Folder | undefined
  historyModalOpen: boolean
  libraryModalOpen: boolean
  libraryModalTab: string
  queueModalOpen: boolean
  settingsModalOpen: boolean
  sleepTimerModalOpen: boolean
  playbackSpeedModalOpen: boolean
  playbackQualityModalOpen: boolean
  urlModalOpen: boolean
  shortcutsModalOpen: boolean
  urlModalUrl: string
  cookieModalOpen: boolean
  // Session only: the sign-in banner comes back on the next launch.
  googleLoginNoticeDismissed: boolean
  userAgentModalOpen: boolean
  toolsModalOpen: boolean
  toolsModalUrl: string
  updateModalOpen: boolean
  // PKTube's own web browser: the page to show and whether its screens are open.
  webOpen: boolean
  // The browser keeps its tab but shrinks into the corner mini player, over the YouTube page.
  webMini: boolean
  // A video of the page is playing in a place the mini player can show.
  webMiniReady: boolean
  // PKTube's controls are laid over a video of the browser: the service switcher steps aside.
  webOverlay: boolean
  // The browser paints the whole window (no inset stripes) while it is open.
  webImmersive: boolean
  webUrl: string
  webService: string
  webRequest: number
  webExtensionsOpen: boolean
  webHomeOpen: boolean
  webCurrentUrl: string
  // Session-only snapshots; never persist page images or account information.
  webServicePreviews: Record<string, { image: string; title: string }>
  // Media that plays in the browser's tabs, so a sounding background page can
  // always be identified and stopped from the small bubble.
  audibleSources: { key: string; label: string; playing: boolean; current: number; duration: number }[]
  audibleCommand: { key: string; action: 'pause' | 'play' | 'focus' } | null
  // Set by the browser page: before shrinking to the corner, promote the tab
  // whose media plays so the mini shows what actually sounds.
  promoteAudible?: () => void
  shareModalUrls: { pageUrl: string; videoUrl: string } | null

  translation: {
    id: string
    text: string
    targetLanguage: string
    x: number
    y: number
  } | null

  // webview
  webview: any
}

export const ui$ = observable<Store>({
  url: '',
  pageUrl: '',

  playerUrl: '',
  playerMode: 'hidden',
  browsePageUrl: '',
  playerPageUrl: '',

  // header
  headerHeight: 0,
  headerShown: true,
  pageTheme: 'system',

  pictureInPicture: false,

  systemDesktopMode: false,
  desktopModeOverride: undefined,

  // modals
  bookmarkModalBookmark: undefined,
  bookmarkModalMode: 'default',
  moveBookmarkModalBookmark: undefined,
  embedVideoId: '',
  feedModalOpen: false,
  folderModalFolder: undefined,
  historyModalOpen: false,
  libraryModalOpen: false,
  libraryModalTab: '',
  queueModalOpen: false,
  settingsModalOpen: false,
  sleepTimerModalOpen: false,
  playbackSpeedModalOpen: false,
  playbackQualityModalOpen: false,
  urlModalOpen: false,
  shortcutsModalOpen: false,
  urlModalUrl: '',
  cookieModalOpen: false,
  googleLoginNoticeDismissed: false,
  userAgentModalOpen: false,
  toolsModalOpen: false,
  toolsModalUrl: '',
  updateModalOpen: false,
  webOpen: false,
  webMini: false,
  webMiniReady: false,
  webOverlay: false,
  webImmersive: false,
  webUrl: '',
  webService: '',
  webRequest: 0,
  webExtensionsOpen: false,
  webHomeOpen: true,
  webCurrentUrl: '',
  webServicePreviews: {},
  audibleSources: [],
  audibleCommand: null,
  promoteAudible: undefined,
  shareModalUrls: null,

  translation: null,

  // webview
  webview: undefined,
})

export function updateUrl(url: string, options: { newTab?: boolean } = {}) {
  if (isWeb) {
    const webview = ui$.webview.get()
    webview?.executeJavaScript?.('NouTube.pause()')
    if (options.newTab) {
      tabs$.openTab(unnormalizeUrl(url))
    } else {
      tabs$.updateTabUrl(unnormalizeUrl(url))
    }
    return
  }

  const webview = ui$.webview.get()
  // In the split watch view the player is its own webview, so a page opened
  // here never replaces what is playing -- pausing it would be a surprise.
  if (!(isAndroid && settings$.miniPlayer.get())) {
    // workaround for beforeunload https://github.com/electron/electron/issues/43314#issuecomment-2399072938
    webview?.executeJavaScript('NouTube.pause()')
  }
  ui$.url.set('')
  ui$.url.set(unnormalizeUrl(url))
}

export const onClearData$ = event()

onClearData$.on(async () => {
  const webview = ui$.webview.get()
  if (!webview) {
    return
  }
  if (isWeb) {
    mainClient.clearData()
    webview.executeJavaScript('document.location.reload()')
  } else {
    webview.clearData()
  }
})
