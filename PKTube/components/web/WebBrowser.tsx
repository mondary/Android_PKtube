import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, BackHandler, Image, Modal, PanResponder, Pressable, ScrollView, Share, StyleSheet, TextInput, View, useColorScheme, useWindowDimensions } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import PKWebModule, { PKWebView, type PKWebViewRef, type PKWebState } from '@/modules/pk-web'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { ui$, updateUrl } from '@/states/ui'
import { settings$ } from '@/states/settings'
import { ensureWebHistory, removeWebStreamRecord, webHistory$, webResume$ } from '@/states/web-history'
import { retryNativeViewCall } from '@/lib/native-view-call'
import {
  castWebStream, closeWebBrowser, downloadWebStream, ensureAdBlocker, ensureSponsorBlock, isNativeStreamOpen, leaveWebBrowser, playWebStream, readWebTabs, toWebAddress,
  VIDEO_RESIZE_MODES, writeWebTabs,
} from '@/lib/web'
import { pausePlayer, setPlayerFullscreenAllowed } from '@/lib/split-view'
import { showToast } from '@/lib/toast'
import { MaterialButton } from '../button/IconButtons'
import { WebExtensions } from './WebExtensions'
import { WebHome } from './WebHome'
import { NouText } from '../NouText'
import { t } from 'i18next'
import { isAndroid } from '@/lib/utils'
import { toYouTubeWatchUrl } from '@/lib/youtube-watch-url'
import { isChromelessService } from '@/lib/web-service-mode'
import { browserTabs, isBrowserHome, requestedTab } from '@/lib/web-tab-routing'
import { bufferedRanges } from '@/lib/web-buffer'
import { claimPlayback } from '@/lib/playback-coordinator'
import { preferStream, sameStreamPage, streamGroup, streamLabel, streamQuality } from '@/lib/web-streams'
import { formatStreamTime, isResumable, type WebStreamRecord } from '@/lib/web-history'
import { saveSitePreview } from '@/lib/web-site-previews'
import { FAB_SIZE, fabStackPosition, resolveFabDock } from '@/lib/service-navigation'

const EMPTY: PKWebState = {
  url: '',
  title: '',
  loading: false,
  progress: 0,
  canGoBack: false,
  canGoForward: false,
  fullscreen: false,
  desktop: false,
}

type DetectedVideo = {
  url: string
  title: string
  /** The frame that carried the stream, and the context its player would send. */
  referer?: string
  cookies?: string
  userAgent?: string
  /** Server and quality shown instead of a bare number, e.g. "cdn.site · 1080p". */
  label?: string
}
/** x, y, width, height of a box, in the page's own pixels. */
type Rect = [number, number, number, number]
/** What a page player last reported about itself. */
type Playback = {
  tab: string
  current: number
  duration: number
  /** Loaded sections, as [start, end] in seconds. Gaps stay empty. */
  buffered?: [number, number][]
  paused: boolean
  rate?: number
  volume?: number
  /** Where the picture sits on the page, and its width over its height. */
  rect?: Rect
  pixels?: number
  /** False in an iframe: its position is then relative to the frame, not the page. */
  top?: boolean
  at: number
}
const INITIAL_PROGRESS: Playback = { tab: '', current: 0, duration: 0, paused: true, at: 0 }
const PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2]
const YOUTUBE_VIDEO = /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtu\.be)\//i
const MINI_MARGIN = 12
const MINI_MAX_WIDTH = 260
const MINI_WIDTH_RATIO = 0.58
// How long "Resume" keeps waiting for a page to detect its stream again.
const RESUME_WAIT_MS = 3 * 60 * 1000

/** m:ss, or h:mm:ss for a long stream. */
const clock = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`
}

/**
 * The fill bar that sits under the site player's buttons. It follows the
 * finger locally and only asks the page to seek once the finger is lifted, so
 * a drag does not flood the video with seeks.
 */
function SeekBar({
  current,
  duration,
  buffered,
  onScrub,
}: {
  current: number
  duration: number
  buffered?: [number, number][]
  onScrub: (value: number, committed: boolean) => void
}) {
  const [width, setWidth] = useState(0)
  const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0
  const metrics = useRef({ width: 0, duration: 0, onScrub })
  useEffect(() => {
    metrics.current = { width, duration, onScrub }
  })
  const seek = (x: number, committed: boolean) => {
    const { width: bar, duration: total, onScrub: notify } = metrics.current
    if (bar <= 0 || total <= 0) return
    notify(Math.min(total, Math.max(0, (x / bar) * total)), committed)
  }
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => seek(event.nativeEvent.locationX, false),
      onPanResponderMove: (event) => seek(event.nativeEvent.locationX, false),
      onPanResponderRelease: (event) => seek(event.nativeEvent.locationX, true),
      onPanResponderTerminate: (event) => seek(event.nativeEvent.locationX, true),
    }),
  ).current
  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, height: 28, justifyContent: 'center' }}
      accessibilityRole="adjustable"
      accessibilityLabel={t('web.progress')}
      accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(current) }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: '#ffffff26' }}>
        {bufferedRanges(buffered, duration).map(([start, end], index) => (
          <View
            key={`${start}-${end}-${index}`}
            style={{
              position: 'absolute',
              height: 4,
              borderRadius: 2,
              // The loaded span is cyan; the played one stays indigo.
              backgroundColor: '#22d3ee',
              left: `${(start / duration) * 100}%`,
              width: `${((end - start) / duration) * 100}%`,
            }}
          />
        ))}
        <View
          style={{
            position: 'absolute',
            height: 4,
            borderRadius: 2,
            backgroundColor: '#818cf8',
            width: `${ratio * 100}%`,
          }}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          left: Math.max(0, ratio * width - 7),
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: 'white',
        }}
      />
    </View>
  )
}
type BrowserTab = {
  id: string
  url: string
  state: PKWebState
  detectedVideos?: DetectedVideo[]
  players?: DetectedVideo[]
  fullscreenPlayer?: string
  service?: string
}

/** Short technical label shown before each stream, e.g. HLS, DASH, MP4. */
const streamKind = (url: string) => {
  const path = url.split(/[?#]/)[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'HLS'
  if (path.endsWith('.mpd')) return 'DASH'
  return path.match(/\.([a-z0-9]{2,5})$/)?.[1].toUpperCase() ?? 'URL'
}

/** The same fill bar for a 0..1 value such as the volume or the brightness. */
function ValueSlider({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  const [width, setWidth] = useState(0)
  const ratio = Math.min(1, Math.max(0, value))
  const metrics = useRef({ width: 0, onChange })
  useEffect(() => {
    metrics.current = { width, onChange }
  })
  const move = (x: number) => {
    const { width: bar, onChange: notify } = metrics.current
    if (bar <= 0) return
    notify(Math.min(1, Math.max(0, x / bar)))
  }
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => move(event.nativeEvent.locationX),
      onPanResponderMove: (event) => move(event.nativeEvent.locationX),
    }),
  ).current
  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, height: 32, justifyContent: 'center' }}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: '#ffffff40' }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: '#818cf8', width: `${ratio * 100}%` }} />
      </View>
      <View
        style={{
          position: 'absolute',
          left: Math.max(0, ratio * width - 7),
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: 'white',
        }}
      />
    </View>
  )
}

const miniButton = {
  position: 'absolute' as const,
  top: 6,
  width: 28,
  height: 28,
  borderRadius: 999,
  backgroundColor: 'rgba(0,0,0,0.62)',
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
}

export const WebBrowser = () => {
  const open = useValue(ui$.webOpen)
  const mini = useValue(ui$.webMini)
  const visited = useValue(ui$.webRequest) > 0
  // The room the mini player moves in, measured on the container so that it
  // matches the YouTube mini player's.
  const [area, setArea] = useState({ width: 0, height: 0 })
  // The page keeps the size it had while the browser covered the screen: the
  // corner player is a cropped, scaled view of that same page, so the site
  // never has to lay itself out again to be shrunk.
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 })
  if (!isAndroid) return null
  return (visited || open) ? (
    <View
      style={[StyleSheet.absoluteFill, { display: 'flex' }]}
      pointerEvents="box-none"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout
        setArea((current) => (current.width === width && current.height === height ? current : { width, height }))
        if (!mini) setPageSize((current) => (current.width === width && current.height === height ? current : { width, height }))
      }}
    >
      <View style={{ flex: 1, display: open ? 'flex' : 'none' }} pointerEvents={mini ? 'box-none' : 'auto'}>
        <WebBrowserPage open={open} mini={mini} area={area} pageSize={pageSize} />
      </View>
      <AudibleBubble />
    </View>
  ) : null
}

const MEDIA_CHIP_SIZE = 44
const MEDIA_CHIP_MARGIN = 14
const AUDIBLE_STACK_INDEX = 1

/**
 * One discreet, draggable chip for the single media player. A tap unfolds the
 * controls above it; scrolling a social feed never stacks more of them.
 */
function AudibleBubble() {
  const sources = useValue(ui$.audibleSources)
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const fabPosition = useValue(settings$.webFabPosition)
  const [expanded, setExpanded] = useState(false)
  const dock = resolveFabDock(fabPosition)
  const { left, top } = fabStackPosition(
    dock,
    AUDIBLE_STACK_INDEX,
    MEDIA_CHIP_SIZE,
    { width, height, top: 0, bottom: insets.top + insets.bottom },
    FAB_SIZE,
    MEDIA_CHIP_MARGIN,
  )
  useEffect(() => {
    if (!sources.length) setExpanded(false)
  }, [sources.length])
  if (!sources.length) return null
  const source = sources[0]
  const ratio = source.duration > 0 ? Math.min(1, Math.max(0, source.current / source.duration)) : 0
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 30 }]}>
      {expanded && (
        <View
          pointerEvents="auto"
          className="rounded-2xl bg-[#27272aF2] p-1.5"
          style={{ position: 'absolute', left: 12, right: 12, top: Math.max(insets.top + 8, top - 62), elevation: 6 }}
        >
          <View className="flex-row items-center gap-1.5">
            <Pressable
              onPress={() => ui$.audibleCommand.set({ key: source.key, action: source.playing ? 'pause' : 'play' })}
              hitSlop={6}
              className="h-9 w-9 items-center justify-center rounded-full bg-white/15 active:bg-white/30"
              accessibilityRole="button"
              accessibilityLabel={source.playing ? t('menus.pause', 'Pause') : t('menus.play', 'Play')}
            >
              <MaterialIcons name={source.playing ? 'pause' : 'play-arrow'} size={22} color="#c7d2fe" />
            </Pressable>
            <Pressable
              onPress={() => ui$.audibleCommand.set({ key: source.key, action: 'focus' })}
              hitSlop={6}
              className="flex-1 flex-row items-center justify-between gap-2"
              accessibilityRole="button"
              accessibilityLabel={source.label}
            >
              <NouText numberOfLines={1} className="flex-1 text-xs font-semibold text-white">
                {source.label || t('web.sitePlayer')}
              </NouText>
              {source.duration > 0 ? (
                <NouText className="text-[10px] text-white/60">
                  {clock(source.current)} / {clock(source.duration)}
                </NouText>
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => {
                ui$.audibleCommand.set({ key: source.key, action: 'pause' })
                setExpanded(false)
              }}
              hitSlop={6}
              className="h-8 w-8 items-center justify-center rounded-full bg-white/15 active:bg-white/30"
              accessibilityRole="button"
              accessibilityLabel={t('web.stop')}
            >
              <MaterialIcons name="close" size={16} color="white" />
            </Pressable>
          </View>
          {source.duration > 0 ? (
            <View className="ml-11 mt-1 h-1 overflow-hidden rounded-full bg-white/15">
              <View className="h-full bg-indigo-400" style={{ width: `${Math.max(2, ratio * 100)}%` }} />
            </View>
          ) : null}
        </View>
      )}
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={source.label || t('web.sitePlayer')}
        onPress={() => setExpanded((value) => !value)}
        style={{ position: 'absolute', left, top, width: MEDIA_CHIP_SIZE, height: MEDIA_CHIP_SIZE }}
      >
        <View
          style={{
            width: MEDIA_CHIP_SIZE,
            height: MEDIA_CHIP_SIZE,
            borderRadius: MEDIA_CHIP_SIZE / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#27272aF2',
            elevation: 6,
          }}
        >
          <MaterialIcons name={source.playing ? 'play-circle-filled' : 'pause-circle-filled'} size={26} color="#c7d2fe" />
          {source.duration > 0 ? (
            <View
              style={{
                position: 'absolute',
                left: 6,
                right: 6,
                bottom: 5,
                height: 2,
                borderRadius: 1,
                backgroundColor: '#ffffff33',
              }}
            >
              <View style={{ width: `${Math.max(4, ratio * 100)}%`, height: 2, borderRadius: 1, backgroundColor: '#a5b4fc' }} />
            </View>
          ) : null}
        </View>
      </Pressable>
    </View>
  )
}

const SHARE_CHIP_SIZE = 40
const SHARE_CHIP_MARGIN = 14
const SHARE_CHIP_STACK_INDEX = 0

/**
 * Green floating button: shares the page being viewed through Android's share
 * sheet. It is docked with the service FAB and moves with it.
 */
function ShareChip({ url, title }: { url: string; title?: string }) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const fabPosition = useValue(settings$.webFabPosition)
  const size = SHARE_CHIP_SIZE
  const dock = resolveFabDock(fabPosition)
  const { left, top } = fabStackPosition(
    dock,
    SHARE_CHIP_STACK_INDEX,
    size,
    { width, height, top: 0, bottom: insets.top + insets.bottom },
    FAB_SIZE,
    SHARE_CHIP_MARGIN,
  )
  const share = () => {
    void Share.share({ title, message: url }).catch(() => undefined)
  }
  return (
    <View style={{ position: 'absolute', left, top, width: size, height: size }}>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={t('web.sharePage')}
        onPress={share}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#16a34ae6',
          elevation: 6,
        }}
      >
        <MaterialIcons name="share" size={20} color="white" />
      </Pressable>
    </View>
  )
}

function WebBrowserPage({ open, mini, area, pageSize }: {
  open: boolean
  mini: boolean
  /** The container the page is laid out in, and the size it keeps while shrunk. */
  area: { width: number; height: number }
  pageSize: { width: number; height: number }
}) {
  const request = useValue(ui$.webRequest)
  const target = useValue(ui$.webUrl)
  const requestedService = useValue(ui$.webService)
  const audibleCommand = useValue(ui$.audibleCommand)
  const extensionsOpen = useValue(ui$.webExtensionsOpen)
  const bookmarks = useValue(settings$.webBookmarks)
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const castSupported = PKWebModule.castSupported === true
  const chromeColor = scheme === 'dark' ? '#09090b' : '#fff'
  const miniPosition = useValue(settings$.miniPlayerPosition)
  const nextId = useRef(2)
  const activeIdRef = useRef('1')
  const editingRef = useRef(false)
  const loadedIds = useRef(new Set<string>())
  const restored = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const refs = useRef<Record<string, PKWebViewRef | null>>({})
  const tabsRef = useRef<BrowserTab[]>([])
  const [tabs, setTabs] = useState<BrowserTab[]>([
    { id: '1', url: 'about:blank', state: EMPTY },
  ])
  const [activeId, setActiveId] = useState('1')
  const [address, setAddress] = useState(target)
  const [streamsOpen, setStreamsOpen] = useState(false)
  const [tabsOpen, setTabsOpen] = useState(false)
  const [castRemoteOpen, setCastRemoteOpen] = useState(false)
  const [castScrub, setCastScrub] = useState<number | null>(null)
  const [castVolume, setCastVolume] = useState<number | null>(null)
  const [castStatus, setCastStatus] = useState<Awaited<ReturnType<typeof PKWebModule.castStatus>>>({ connected: false })
  const waitingForCast = useRef('')
  useEffect(() => {
    if (!castSupported || !open) return
    let alive = true
    const refresh = () => {
      void PKWebModule.castStatus().then(status => {
        if (!alive) return
        setCastStatus(status)
        if (status.connected && status.loaded && status.url === waitingForCast.current && waitingForCast.current) {
          waitingForCast.current = ''
          setStreamsOpen(false)
          setCastRemoteOpen(true)
        }
      }).catch(() => undefined)
    }
    refresh()
    const timer = setInterval(refresh, 1500)
    return () => { alive = false; clearInterval(timer) }
  }, [castSupported, open])
  useEffect(() => {
    if (castRemoteOpen) setCastVolume(null)
  }, [castRemoteOpen])
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [manualPlayer, setManualPlayer] = useState<{ tab: string; id: string }>()
  // Every page player of every tab, by port. Only one that plays, or that PKTube
  // attached its controls to, ever reports.
  const [playback, setPlayback] = useState<Record<string, Playback>>({})
  // Which media of which tab currently plays, attached or not: the bar shows
  // a single player, so each source also remembers when it started.
  const [audible, setAudible] = useState<Record<string, { tab: string; playing: boolean; muted: boolean; startedAt: number }>>({})
  // The player the mini player shows, fixed when the browser shrinks.
  const [miniPlayer, setMiniPlayer] = useState('')
  const [locked, setLocked] = useState(false)
  const [rate, setRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [brightness, setBrightness] = useState(1)
  const [panel, setPanel] = useState<'none' | 'brightness' | 'volume' | 'speed' | 'resize'>('none')
  const [collapsed, setCollapsed] = useState(false)
  const [touched, setTouched] = useState(0)
  const bump = () => setTouched(Date.now())
  const sitePlayerRef = useRef('')
  const seekingRef = useRef(false)
  const nativePlayerOpen = useRef(false)
  // Resolves when the Android player closes; a stream chosen while it is open waits for it.
  const nativeDone = useRef<Promise<void> | null>(null)
  const [chromeHidden, setChromeHidden] = useState(false)
  const resizeMode = useValue(settings$.playerResizeMode)
  // The YouTube video floats over the browser in the corner on the right:
  // the controls give it that corner.
  const playerMode = useValue(ui$.playerMode)
  const playerUrl = useValue(ui$.playerUrl)
  const ytMini = playerMode === 'mini' && !!playerUrl

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0]
  const tabIsPlaying = (tab: BrowserTab) =>
    Object.values(audible).some(item => item.tab === tab.id && item.playing) ||
    (!!castStatus.connected && !!castStatus.playing && !!castStatus.url && !!tab.detectedVideos?.some(video => video.url === castStatus.url))
  // The tab that owns the stream on the TV: the remote lists its other
  // qualities even when the user has moved on to another tab.
  const castTab = castStatus.url
    ? tabs.find(tab => tab.detectedVideos?.some(video => video.url === castStatus.url))
    : undefined
  // Service tabs normally stay out of the browser overview, except while they
  // play: otherwise there is no way to find the source of the sound.
  const browserTabIds = new Set(browserTabs(tabs).map(tab => tab.id))
  const visibleTabs = tabs.filter(tab => browserTabIds.has(tab.id) || tabIsPlaying(tab))
  // The start page is the tab that has no address yet. Deriving it from the
  // tab keeps it right whatever a modal does to the shared flags.
  // When opened by a link, the initial blank tab exists for one render before
  // the request effect routes it to the destination. Do not flash the home
  // page during that hand-off.
  // An about:blank tab is the favorites page, even when the last request
  // still names a site: otherwise Back from the first page left a blank screen.
  const home = (activeTab?.url === 'about:blank' && !activeTab?.state.loading) ||
    isBrowserHome(activeTab?.url, target, open)
  const chromelessService = isChromelessService(activeTab?.service)
  // Share chip: every real page can be shared, chromeless services included.
  const shareUrl = !home && activeTab && activeTab.url !== 'about:blank' ? activeTab.url : ''
  const homeRef = useRef(home)
  const detectedVideos = activeTab?.detectedVideos ?? []
  const castStreams = castTab?.detectedVideos ?? detectedVideos
  // The latest list for a stream chosen while a detection is not in the state yet.
  const detectedRef = useRef(detectedVideos)
  useEffect(() => {
    detectedRef.current = detectedVideos
  }, [detectedVideos])
  const history = useValue(webHistory$.records)
  const players = activeTab?.players ?? []
  const count = detectedVideos.length || players.length
  const state = activeTab?.state ?? EMPTY
  // Streams already met on this page, offered again when the sheet opens.
  const pageHistory = useMemo(
    () => (state.url ? history.filter((record) => sameStreamPage(record.pageUrl, state.url)).slice(0, 5) : []),
    [history, state.url],
  )
  // "Resume" is waiting for this page to find the stream again.
  const resume = useValue(webResume$)
  const [resumeTick, setResumeTick] = useState(0)
  const resumeAttempt = useRef('')
  useEffect(() => {
    resumeAttempt.current = ''
    if (!resume) return
    const timer = setTimeout(() => setResumeTick((value) => value + 1), 5000)
    return () => clearTimeout(timer)
  }, [resume?.armedAt])
  const resumeWaiting = !!resume && !!activeTab && sameStreamPage(activeTab.url, resume.pageUrl)
  const fullscreenPlayer = activeTab?.fullscreenPlayer
  // The most recently playing player of this tab: in fullscreen the page hands
  // it its controls, even when the video sits in another site's iframe.
  const playingId = useMemo(() => Object.entries(playback)
    .filter(([, item]) => item.tab === activeId && !item.paused)
    .sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? '', [playback, activeId])
  // Chosen once per fullscreen: a paused video is no longer "playing", but the
  // controls have to stay on it.
  const [fullscreenVideo, setFullscreenVideo] = useState('')
  const manualId = manualPlayer?.tab === activeId ? manualPlayer.id : ''
  const fullscreen = !!(state.fullscreen || fullscreenPlayer)
  const sitePlayer = fullscreenPlayer || manualId || (state.fullscreen ? (fullscreenVideo || playingId) : '')
  useEffect(() => {
    if (!fullscreen) { setFullscreenVideo(''); return }
    if (playingId) setFullscreenVideo(playingId)
  }, [fullscreen, playingId])
  const overlay = !!sitePlayer || fullscreen
  const progress = playback[sitePlayer] ?? INITIAL_PROGRESS
  // The chip hides while a page player owns the screen: its controls win.
  const shareChipVisible = !mini && !overlay && !locked && !!shareUrl
  // A video can follow into the corner when the page is in fullscreen (the
  // picture fills the view) or when the player is in the page itself.
  const miniReady = (!!playingId && (fullscreen || playback[playingId]?.top === true))
    // Any playing media of the active tab can follow into the corner — sound
    // alone counts: the mini shows the page, so it works on any site.
    || Object.values(audible).some(item => item.tab === activeId && item.playing)
  // Media that sounds somewhere the user cannot see: not the active tab's
  // overlay player, not the mini player. The bubble lists it permanently.
  const audibleSources = (() => {
    const playing = Object.entries(audible)
      .filter(([, item]) => item.playing)
      .filter(([id]) => !(mini || (overlay && id === sitePlayer)))
    // One unique player in the bar: what sounds first, otherwise the freshest
    // — scrolling through autoplay reels must not stack readers.
    const primary = playing
      .slice()
      .sort(([, a], [, b]) => Number(a.muted) - Number(b.muted) || b.startedAt - a.startedAt)[0]
    if (!primary) return []
    const [id, item] = primary
    const tab = tabs.find((entry) => entry.id === item.tab)
    const title = tab?.players?.find(player => player.url === id)?.title || tab?.state.title || tab?.url || ''
    const progress = playback[id]
    return [{ key: id, tab: item.tab, label: title, playing: item.playing, current: progress?.current ?? 0, duration: progress?.duration ?? 0 }]
  })()
  const audibleSourcesKey = JSON.stringify(audibleSources)
  const audibleRef = useRef(audible)
  useEffect(() => { audibleRef.current = audible })
  useEffect(() => {
    ui$.audibleSources.set(JSON.parse(audibleSourcesKey) as { key: string; label: string; playing: boolean; current: number; duration: number }[])
  }, [audibleSourcesKey])
  // Before the browser shrinks to the corner, bring forward the tab whose
  // media plays, so the mini shows what actually sounds.
  useEffect(() => {
    ui$.promoteAudible.set(() => {
      const playing = Object.entries(audibleRef.current).filter(([, item]) => item.playing)
      const chosen = playing.find(([, item]) => item.tab === activeIdRef.current) ?? playing[0]
      if (!chosen) return
      const tab = tabsRef.current.find((entry) => entry.id === chosen[1].tab)
      if (tab && tab.id !== activeIdRef.current) selectTab(tab)
    })
  }, [])
  useEffect(() => () => {
    ui$.audibleSources.set([])
    ui$.promoteAudible.set(undefined)
  }, [])
  // Leaving the app with playing page media hands it to the system picture in
  // picture, like the YouTube player already does.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'background' || !ui$.webOpen.peek() || !settings$.pictureInPicture.peek()) return
      // The Android player pins the window itself when the user leaves.
      if (isNativeStreamOpen()) return
      const playing = Object.entries(audibleRef.current).filter(([, item]) => item.playing)
      if (!playing.length) return
      const chosen = playing.find(([, item]) => item.tab === activeIdRef.current) ?? playing[0]
      const tab = tabsRef.current.find((entry) => entry.id === chosen[1].tab)
      if (tab && tab.id !== activeIdRef.current) selectTab(tab)
      ui$.webMini.set(false)
      void (NouTubeViewModule as { enterPictureInPicture?: () => Promise<unknown> }).enterPictureInPicture?.()
    })
    return () => subscription.remove()
  }, [])
  useEffect(() => {
    if (!audibleCommand) return
    const item = audibleRef.current[audibleCommand.key]
    if (item) {
      if (audibleCommand.action === 'pause') {
        void refs.current[item.tab]?.controlVideo(audibleCommand.key, 'pause', 0).catch(() => false)
      } else if (audibleCommand.action === 'play') {
        void refs.current[item.tab]?.controlVideo(audibleCommand.key, 'play', 0).catch(() => false)
      } else if (ui$.webOpen.peek()) {
        const tab = tabsRef.current.find((entry) => entry.id === item.tab)
        if (tab) {
          ui$.webMini.set(false)
          selectTab(tab)
        }
      }
    }
    ui$.audibleCommand.set(null)
  }, [audibleCommand])
  // One unique player: a new YouTube video pauses the page's media and takes
  // the corner back from the mini player.
  const lastPlayerUrl = useRef('')
  useEffect(() => {
    if (!playerUrl) {
      lastPlayerUrl.current = ''
      return
    }
    if (lastPlayerUrl.current === playerUrl) return
    const knownPlayer = lastPlayerUrl.current !== ''
    lastPlayerUrl.current = playerUrl
    // A YouTube video takes the app back: the stream's corner player goes away.
    if (isNativeStreamOpen()) {
      void PKWebModule.closeVideo().catch(() => undefined)
      return
    }
    if (!knownPlayer && !ui$.webMini.peek()) return
    for (const [id, item] of Object.entries(audibleRef.current)) {
      if (item.playing) void refs.current[item.tab]?.controlVideo(id, 'pause', 0).catch(() => false)
    }
    if (ui$.webMini.peek()) closeWebBrowser()
  }, [playerUrl])
  const stateRef = useRef(state)
  const fullscreenRef = useRef(fullscreen)
  const playingRef = useRef(playingId)
  const tabIds = tabs.map((tab) => tab.id).join(',')

  // Tabs survive a restart: only addresses and titles are kept, the pages load again.
  useEffect(() => {
    let alive = true
    void readWebTabs().then((saved) => {
      if (!alive) return
      restored.current = true
      const live = tabsRef.current
      // Fresh ids: the live tabs already own theirs.
      const brought = saved.tabs
        .filter((entry) => !live.some((tab) => tab.url === entry.url))
        .map((entry, index) => ({
          id: `r${index}`,
          url: entry.url,
          service: entry.service,
          state: { ...EMPTY, url: entry.url, title: entry.title },
        }))
      nextId.current = Math.max(nextId.current, ...live.map((tab) => (Number(tab.id) || 0) + 1))
      if (!brought.length) return
      setTabs((current) => [
        ...brought.filter((entry) => !current.some((tab) => tab.url === entry.url)),
        ...current,
      ])
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!restored.current) return
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      const current = tabsRef.current
      const active = current.find((tab) => tab.id === activeIdRef.current)
      writeWebTabs(
        current
          .filter((tab) => /^https?:\/\//i.test(tab.url))
          .map((tab) => ({ id: tab.id, url: tab.url, title: tab.state.title, service: tab.service })),
        active && /^https?:\/\//i.test(active.url) ? active.url : '',
      )
    }, 400)
  }, [tabs, activeId])

  // The browser owns the whole window: the layout drops its status and
  // navigation-bar stripes so a fullscreen video leaves no white strip.
  useEffect(() => {
    ui$.webImmersive.set(open && !mini)
    // A video behind the browser must not take the screen on rotation.
    setPlayerFullscreenAllowed(!open || mini)
    return () => {
      ui$.webImmersive.set(false)
      setPlayerFullscreenAllowed(true)
    }
  }, [open, mini])

  // A fullscreen page player gets the whole screen, system bars included.
  useEffect(() => {
    void PKWebModule.setFullscreenBars(open && !mini && fullscreen).catch(() => undefined)
  }, [open, mini, fullscreen])
  useEffect(() => () => {
    void PKWebModule.setFullscreenBars(false).catch(() => undefined)
  }, [])

  // Leaving the browser for good stops its video: one plays at a time.
  useEffect(() => {
    if (open) return
    // A resume waits for a page that is no longer coming.
    webResume$.set(null)
    const view = refs.current[activeIdRef.current]
    if (fullscreenRef.current) void view?.exitFullscreen()
    const id = sitePlayerRef.current || playingRef.current
    if (id) void view?.controlVideo(id, 'pause', 0).catch(() => false)
    setTabsOpen(false)
    setStreamsOpen(false)
    setManualPlayer(undefined)
    setPanel('none')
    setMiniPlayer('')
    setPlayback({})
  }, [open])

  // The tab panel and the stream sheet are separate windows on Android: they
  // have to be closed when the browser stops covering the screen.
  useEffect(() => {
    if (!mini) return
    setTabsOpen(false)
    setStreamsOpen(false)
    setPanel('none')
    setMiniPlayer(playingRef.current)
  }, [mini])

  useEffect(() => {
    if (ui$.webMiniReady.get() !== miniReady) ui$.webMiniReady.set(miniReady)
  }, [miniReady])

  useEffect(() => {
    if (ui$.webOverlay.get() !== overlay) ui$.webOverlay.set(overlay)
  }, [overlay])

  useEffect(() => {
    playingRef.current = playingId
  }, [playingId])

  // The YouTube video and a page video never talk over each other.
  useEffect(() => {
    if (playingId && ui$.playerUrl.peek()) pausePlayer()
  }, [playingId])

  useEffect(() => {
    if (home) setChromeHidden(false)
  }, [home])

  // Save a small in-memory preview while the tab has a drawing surface; a
  // hidden or detached GeckoView cannot always capture pixels on demand.
  useEffect(() => {
    if (!open || home || state.loading || !state.url) return
    let active = true
    const timer = setTimeout(() => {
      void refs.current[activeId]?.thumbnail().then(image => {
        if (active) {
          setPreviews(current => ({ ...current, [activeId]: image }))
          const sites = [...settings$.favoriteSites.peek(), ...settings$.webBookmarks.peek(), ...settings$.webLibrary.peek()]
          const matching = sites.filter((site) => {
            try {
              const saved = new URL(site.url)
              const current = new URL(state.url)
              return saved.href === current.href || (saved.pathname === '/' && saved.hostname.replace(/^www\./, '') === current.hostname.replace(/^www\./, ''))
            } catch { return false }
          })
          for (const site of matching) void saveSitePreview(site.url, image).catch(() => {})
        }
      }).catch(() => {})
    }, 500)
    return () => { active = false; clearTimeout(timer) }
  }, [activeId, open, home, state.loading, state.url])

  useEffect(() => {
    void ensureAdBlocker()
    void ensureSponsorBlock()
    void ensureWebHistory()
    // Let Mozilla's store supply upstream updates instead of maintaining add-ons in PKTube.
    void PKWebModule.updateExtensions().catch(() => undefined)
  }, [])

  useEffect(() => {
    void PKWebModule.setPreferredColorScheme(scheme === 'dark' ? 'dark' : 'light').catch(() => undefined)
  }, [scheme])

  useEffect(() => {
    for (const tab of tabs) {
      if (tab.id !== activeId) continue
      if (loadedIds.current.has(tab.id) || !refs.current[tab.id]) continue
      if (!tab.url || tab.url === 'about:blank') continue
      loadedIds.current.add(tab.id)
      retryNativeViewCall(
        () => refs.current[tab.id]?.loadUrl(tab.url),
        () => !refs.current[tab.id],
      )
    }
  }, [tabs, tabIds, activeId])

  useEffect(() => {
    if (!open) return
    setManualPlayer(undefined)
    setTabsOpen(false)
    // One tab per service: asking for one that is already open returns to it.
    const key = target || 'about:blank'
    const currentTabs = tabsRef.current
    const existing = requestedTab(currentTabs, target, requestedService)
    if (existing) { selectTab(existing); return }
    const current = currentTabs.find(tab => tab.id === activeIdRef.current)
    if (requestedService || (current && (current.url !== 'about:blank' || isChromelessService(current.service)))) {
      const id = String(nextId.current++)
      setTabs(tabs => [...tabs, { id, url: key, service: requestedService || undefined, state: EMPTY }])
      setActiveId(id)
    } else {
      setTabs(tabs => tabs.map(tab => tab.id === activeIdRef.current ? { ...tab, url: key, service: undefined } : tab))
    }
    ui$.webHomeOpen.set(key === 'about:blank')
    setAddress(key === 'about:blank' ? '' : key)
  }, [request, open, target, requestedService])

  const showBrowserHome = () => {
    const existing = tabsRef.current.find((tab) => !isChromelessService(tab.service) && tab.url === 'about:blank')
    if (existing) {
      selectTab(existing)
    } else {
      addTab()
    }
  }

  // Back goes up the active tab's history; at its start it closes that tab.
  // From the mini player it closes the browser.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!open) return false
      if (mini) { closeWebBrowser(); return true }
      if (fullscreenRef.current) {
        setManualPlayer(undefined)
        void refs.current[activeIdRef.current]?.exitFullscreen()
        return true
      }
      if (sitePlayer) { setManualPlayer(undefined); return true }
      if (ui$.webExtensionsOpen.get()) {
        ui$.webExtensionsOpen.set(false)
        return true
      }
      const current = stateRef.current
      if (home) {
        // Back on the start page never switches services.
        return true
      }
      if (current.canGoBack) {
        void refs.current[activeIdRef.current]?.goBack()
        return true
      }
      if (!chromelessService) showBrowserHome()
      return true
    })
    return () => subscription.remove()
  }, [open, home, sitePlayer, mini, chromelessService])

  const go = (value: string) => {
    const url = toWebAddress(value)
    setChromeHidden(false)
    loadedIds.current.add(activeId)
    setTabs(current => current.map(tab => tab.id === activeId ? { ...tab, url, service: undefined } : tab))
    ui$.webHomeOpen.set(false)
    setAddress(url)
    editingRef.current = false
    void refs.current[activeId]?.loadUrl(url)
  }

  const addTab = () => {
    setTabsOpen(false)
    ui$.webHomeOpen.set(true)
    const id = String(nextId.current++)
    setTabs((current) => [...current, { id, url: 'about:blank', state: EMPTY }])
    setActiveId(id)
    setAddress('')
    editingRef.current = false
  }

  function selectTab(tab: BrowserTab) {
    setTabsOpen(false)
    setChromeHidden(false)
    ui$.webHomeOpen.set(tab.url === 'about:blank')
    setActiveId(tab.id)
    setAddress(tab.url === 'about:blank' ? '' : tab.state.url || tab.url)
    editingRef.current = false
  }

  const closeTab = useCallback((id: string) => {
    const current = tabsRef.current
    const index = current.findIndex((tab) => tab.id === id)
    if (index < 0) return
    refs.current[id] = null
    loadedIds.current.delete(id)
    setPreviews(current => { const next = { ...current }; delete next[id]; return next })
    setAudible(current => Object.fromEntries(Object.entries(current).filter(([, item]) => item.tab !== id)))
    if (current.length === 1) {
      const replacement = { id: String(nextId.current++), url: 'about:blank', state: EMPTY }
      setTabs([replacement])
      setActiveId(replacement.id)
      setAddress('')
      ui$.webHomeOpen.set(true)
      editingRef.current = false
      return
    }
    const remaining = current.filter((tab) => tab.id !== id)
    setPlayback((items) => Object.fromEntries(Object.entries(items).filter(([, item]) => item.tab !== id)))
    if (!remaining.some((tab) => !isChromelessService(tab.service))) {
      const replacement = { id: String(nextId.current++), url: 'about:blank', state: EMPTY }
      setTabs([...remaining, replacement])
      if (activeIdRef.current === id) {
        setActiveId(replacement.id)
        setAddress('')
        ui$.webHomeOpen.set(true)
        editingRef.current = false
      }
      return
    }
    setTabs(remaining)
    if (activeIdRef.current === id) {
      const next = remaining.find((tab) => !isChromelessService(tab.service)) ?? remaining[Math.min(index, remaining.length - 1)]
      setActiveId(next.id)
      setAddress(next.state.url || next.url)
      editingRef.current = false
    }
  }, [])

  const toggleBookmark = () => {
    const url = state.url
    if (!/^https?:\/\//i.test(url)) return
    const current = settings$.webBookmarks.get()
    const existing = current.some((bookmark) => bookmark.url === url)
    settings$.webBookmarks.set(
      existing
        ? current.filter((bookmark) => bookmark.url !== url)
        : [...current, { name: state.title.trim() || new URL(url).hostname, url }],
    )
    if (!existing) {
      void refs.current[activeId]?.thumbnail()
        .then((image) => saveSitePreview(url, image))
        .catch(() => {})
    }
    showToast(t(existing ? 'web.bookmarkRemoved' : 'web.bookmarkAdded'))
  }

  const isBookmarked = Boolean(state.url && bookmarks.some((bookmark) => bookmark.url === state.url))

  // One confirmation, then every browser tab closes; a fresh home tab remains.
  const closeAllTabs = () => {
    Alert.alert(t('web.closeAllTabs'), t('web.closeAllTabsConfirm'), [
      { text: t('buttons.cancel'), style: 'cancel' },
      {
        text: t('web.closeAllTabs'),
        style: 'destructive',
        onPress: () => {
          for (const tab of visibleTabs) closeTab(tab.id)
          setTabsOpen(false)
        },
      },
    ])
  }

  const showTabs = async () => {
    setTabsOpen(true)
    const id = activeId
    if (home || !state.url) return
    try {
      const image = await refs.current[id]?.thumbnail()
      if (image && refs.current[id]) setPreviews(current => ({ ...current, [id]: image }))
    } catch { /* A not-yet-painted page still has its title in the overview. */ }
  }

  const control = (id: string, action: string, value = 0) =>
    refs.current[activeId]?.controlVideo(id, action, value).catch(() => false)

  useEffect(() => {
    if (!open || !overlay) return
    setLocked(false)
    setBrightness(1)
    setPanel('none')
    setCollapsed(false)
  }, [activeId, open, overlay, fullscreen])

  useEffect(() => {
    if (!open || !sitePlayer) return
    const view = refs.current[activeId]
    sitePlayerRef.current = sitePlayer
    seekingRef.current = false
    setRate(1)
    setVolume(1)
    void view?.controlVideo(sitePlayer, 'attach', 0).catch(() => false)
    return () => {
      sitePlayerRef.current = ''
      void view?.controlVideo(sitePlayer, 'release', 0).catch(() => false)
    }
  }, [activeId, open, sitePlayer])

  useEffect(() => {
    if (!open || !sitePlayer) return
    void refs.current[activeId]?.controlVideo(sitePlayer, 'resize', VIDEO_RESIZE_MODES.indexOf(resizeMode)).catch(() => false)
  }, [activeId, open, sitePlayer, resizeMode])

  const openPlayer = async (id: string) => {
    if (!await control(id, 'open')) { showToast(t('web.playerError')); return }
    if (activeIdRef.current !== activeId || !ui$.webOpen.peek()) return
    if (fullscreen && sitePlayer && sitePlayer !== id) {
      void control(sitePlayer, 'pause')
      void refs.current[activeId]?.exitFullscreen()
    }
    setManualPlayer({ tab: activeId, id })
    setCollapsed(false)
    bump()
    setStreamsOpen(false)
  }

  const playStream = async (
    video: DetectedVideo,
    options: { positionMs?: number; include?: DetectedVideo[]; fromHistory?: boolean; onStarted?: () => void } = {},
  ) => {
    // A stream chosen while the corner player is still open replaces it.
    if (nativePlayerOpen.current) {
      void PKWebModule.closeVideo().catch(() => undefined)
      await Promise.race([nativeDone.current, new Promise((resolve) => setTimeout(resolve, 1_500))])
      if (nativePlayerOpen.current) return
    }
    setStreamsOpen(false)
    if (YOUTUBE_VIDEO.test(video.url)) {
      closeWebBrowser()
      updateUrl(toYouTubeWatchUrl(video.url))
      return
    }

    let finishSession!: () => void
    nativeDone.current = new Promise<void>((resolve) => { finishSession = resolve })
    nativePlayerOpen.current = true
    const handoff = sitePlayer || (players.length === 1 ? players[0].url : '')
    // The page the stream came from is kept with it, so the film can be resumed.
    const page = /^https?:\/\//i.test(state.url) ? { url: state.url, title: state.title } : undefined
    // The first progress tick means the stream really plays; until then a
    // resume stays armed, so a stream the player cannot read falls back to the
    // site player instead of leaving the page without the film.
    let started = false
    const signalStarted = () => {
      if (started) return
      started = true
      options.onStarted?.()
    }
    const events = PKWebModule as unknown as { addListener?: (name: string, listener: () => void) => { remove?: () => void } }
    const progressSubscription = options.onStarted
      ? events.addListener?.('playerProgress', signalStarted)
      : undefined
    try {
      if (handoff) await control(handoff, 'handoff')
      const seen = new Set<string>()
      const chosen = [...(detectedRef.current ?? []), ...(options.include ?? [])]
        .filter((stream) => (seen.has(stream.url) ? false : (seen.add(stream.url), true)))
      const sources = [...chosen].reverse()
        .filter(stream => !YOUTUBE_VIDEO.test(stream.url))
        .map(stream => ({
          url: stream.url,
          label: streamQuality(stream.url) || streamKind(stream.url),
          referer: stream.referer || state.url,
          userAgent: stream.userAgent || '',
          cookies: stream.cookies || '',
        }))
      // PK Vidéocaster takes the sound: YouTube and the page videos pause.
      // The native player takes the screen too: the page must not stay in its
      // own fullscreen underneath, or shrinking the stream would show it again.
      if (fullscreen) void refs.current[activeId]?.exitFullscreen()
      claimPlayback({ kind: 'native', id: video.url })
      const index = sources.findIndex(stream => stream.url === video.url)
      const result = await playWebStream(sources, index < 0 ? 0 : index, options.positionMs ?? 0, page)
      if (result.started) {
        signalStarted()
        // The tab may have changed while the corner player was open: the page
        // that lent its player is still the one to tell.
        if (handoff) void control(handoff, 'finish-handoff')
        return
      }
      if (activeIdRef.current !== activeId || !ui$.webOpen.peek()) return
      if (handoff) {
        showToast(t('web.playerFallback'))
        await control(handoff, 'return')
        // The site player keeps the film: take it up where the native one failed.
        if (options.positionMs) void control(handoff, 'seek', options.positionMs / 1000)
        setManualPlayer({ tab: activeId, id: handoff })
        setCollapsed(false)
        bump()
      } else if (options.fromHistory) {
        // The address a site hands out usually expires: the page has to detect a fresh one.
        showToast(t('web.streamExpired'))
        setStreamsOpen(true)
      } else if (players.length) {
        setStreamsOpen(true)
      }
    } catch {
      if (handoff) void control(handoff, 'return')
      showToast(t('web.playerError'))
    } finally {
      progressSubscription?.remove?.()
      nativePlayerOpen.current = false
      finishSession()
    }
  }

  // A stream met on this page before: its address may still work, and it
  // takes the film up where it stopped.
  const playRecord = (record: WebStreamRecord) => {
    const video: DetectedVideo = {
      url: record.streamUrl,
      title: record.pageTitle,
      referer: record.referer || undefined,
      userAgent: record.userAgent || undefined,
      label: record.streamLabel,
    }
    return playStream(video, {
      positionMs: isResumable(record) ? record.positionMs : 0,
      include: [video],
      fromHistory: true,
    })
  }

  // "Resume" opened the page: the film plays again as soon as the page has
  // found its stream, which on some sites only happens once play is pressed.
  // A site can hand out a new address on every visit, so the stream is also
  // matched by its server and, failing that, as the best stream of the page.
  useEffect(() => {
    const pending = resume
    if (!pending || !open || mini) return
    if (Date.now() - pending.armedAt > RESUME_WAIT_MS) {
      webResume$.set(null)
      return
    }
    // This render's tabs: a stream that was just detected is already in them.
    const tab = tabs.find((entry) => entry.id === activeId)
    // Not this page yet: the tab is still on its way there.
    if (!tab || !sameStreamPage(tab.url, pending.pageUrl) || tab.state.loading) return
    if (!sameStreamPage(tab.state.url || tab.url, pending.pageUrl)) {
      // The site went somewhere else: nothing of this film is coming.
      webResume$.set(null)
      return
    }
    const videos = tab.detectedVideos ?? []
    const exact = videos.find((video) => streamGroup(video.url) === pending.group)
    const match = exact
    if (!match || nativePlayerOpen.current || resumeAttempt.current === pending.key) return
    resumeAttempt.current = pending.key
    void playStream(match, {
      positionMs: pending.positionMs,
      fromHistory: true,
      onStarted: () => webResume$.set(null),
    }).finally(() => setResumeTick((value) => value + 1))
    // playStream belongs to the render this effect was made in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, activeId, tabs, open, mini, resumeTick])

  // The page found no address the native player can read (a player driven by
  // MediaSource, or a stream that needs the site's own DRM). The site player
  // still has the film: start it and take it up where it stopped.
  const resumeSitePlayer = useRef('')
  const resumeSiteStarted = useRef(false)
  const resumeSiteSeeked = useRef(false)
  useEffect(() => {
    if (!resume) {
      resumeSitePlayer.current = ''
      resumeSiteStarted.current = false
      resumeSiteSeeked.current = false
    }
  }, [resume])
  useEffect(() => {
    const pending = resume
    if (!pending || !open || mini) return
    const tab = tabs.find((entry) => entry.id === activeId)
    if (!tab || tab.state.loading) return
    if (!sameStreamPage(tab.state.url || tab.url, pending.pageUrl)) return
    if (nativePlayerOpen.current) return
    const players = tab.players ?? []
    if (!players.length) return
    // Give the page a moment to hand its stream to the native player first.
    if (Date.now() - pending.armedAt < 5000) return
    const id = resumeSitePlayer.current || (() => {
      const candidates = players.map((player) => ({
        url: player.url,
        duration: playback[player.url]?.duration ?? 0,
      }))
      const filmDuration = pending.durationMs / 1000
      // The film's own player has the length the resume remembers; an ad or a
      // trailer is shorter, so the longest player is the next best guess.
      const sameFilm = candidates.find((player) =>
        player.duration > 0 && filmDuration > 0 && Math.abs(player.duration - filmDuration) < filmDuration * 0.2,
      )
      return (sameFilm ?? (candidates.length === 1 ? candidates[0] : undefined))?.url || ''
    })()
    if (!id) return
    resumeSitePlayer.current = id
    if (!resumeSiteStarted.current) {
      resumeSiteStarted.current = true
      setStreamsOpen(false)
      void control(id, 'start', 0)
    }
    const state = playback[id]
    if (state && state.duration > 0 && !resumeSiteSeeked.current) {
      resumeSiteSeeked.current = true
      void control(id, 'seek', pending.positionMs / 1000)
      void control(id, 'play', 0)
      webResume$.set(null)
      showToast(t('web.resumeSitePlayer'))
    }
    // playStream belongs to the render this effect was made in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, activeId, tabs, open, mini, playback, resumeTick])

  useEffect(() => {
    if (!resume) return
    const timer = setTimeout(() => webResume$.set(null), RESUME_WAIT_MS)
    return () => clearTimeout(timer)
  }, [resume])

  // The panel covers the page's own controls; it folds away when left alone.
  useEffect(() => {
    if (!overlay || collapsed || locked || panel !== 'none' || streamsOpen) return
    if (sitePlayer && progress.paused) return
    const timer = setTimeout(() => setCollapsed(true), 12000)
    return () => clearTimeout(timer)
  }, [overlay, sitePlayer, progress.paused, collapsed, locked, panel, streamsOpen, touched])

  const leavePlayer = () => {
    if (fullscreen) void refs.current[activeId]?.exitFullscreen()
    setManualPlayer(undefined)
    setPanel('none')
  }

  useEffect(() => {
    stateRef.current = state
    fullscreenRef.current = fullscreen
    homeRef.current = home
    tabsRef.current = tabs
    activeIdRef.current = activeId
  }, [state, fullscreen, tabs, activeId, closeTab, home])

  // ── The corner mini player ────────────────────────────────────────────────
  // The page is not rebuilt for the corner: it keeps its full size and the
  // frame shows the part of it the video occupies, scaled down. A fullscreen
  // video fills the view, so that part is the band of the screen with the
  // video's own shape; a player in the page reports where it sits.
  const shown = playback[miniPlayer]
  const pageWidth = pageSize.width || area.width
  const pageHeight = pageSize.height || area.height
  const crop: Rect = (() => {
    if (!fullscreen) {
      const box = shown?.rect
      if (box && box[2] > 0 && box[3] > 0 && shown?.top) {
        return [insets.left + box[0], insets.top + box[1], box[2], box[3]]
      }
      return [0, 0, pageWidth, pageHeight]
    }
    const shape = shown?.pixels && shown.pixels > 0 ? shown.pixels : pageWidth / pageHeight
    if (shape >= pageWidth / pageHeight) {
      const height = pageWidth / shape
      return [0, (pageHeight - height) / 2, pageWidth, height]
    }
    const width = pageHeight * shape
    return [(pageWidth - width) / 2, 0, width, pageHeight]
  })()
  let boxWidth = Math.min(area.width * MINI_WIDTH_RATIO, MINI_MAX_WIDTH)
  let boxHeight = boxWidth * crop[3] / crop[2]
  const boxMaxHeight = area.height * 0.5
  if (boxHeight > boxMaxHeight) {
    boxHeight = boxMaxHeight
    boxWidth = boxHeight * crop[2] / crop[3]
  }
  const scale = crop[2] > 0 ? boxWidth / crop[2] : 1
  // The room the box's top-left corner can move in, inside the margins.
  const rangeX = Math.max(0, area.width - boxWidth - MINI_MARGIN * 2)
  const rangeY = Math.max(0, area.height - boxHeight - MINI_MARGIN * 2)
  const base = useMemo(
    () => ({
      x: MINI_MARGIN + (miniPosition?.x ?? 1) * rangeX,
      y: MINI_MARGIN + (miniPosition?.y ?? 1) * rangeY,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- box and room are derived from area
    [miniPosition, rangeX, rangeY, boxWidth, boxHeight],
  )
  const frameRef = useRef<React.ComponentRef<typeof View>>(null)

  const clampToArea = (dx: number, dy: number) => ({
    left: Math.min(MINI_MARGIN + rangeX, Math.max(MINI_MARGIN, base.x + dx)),
    top: Math.min(MINI_MARGIN + rangeY, Math.max(MINI_MARGIN, base.y + dy)),
  })

  // Stay wherever the box was let go, kept inside the margins.
  const drop = (dx: number, dy: number) => {
    const { left, top } = clampToArea(dx, dy)
    settings$.miniPlayerPosition.set({
      x: rangeX ? (left - MINI_MARGIN) / rangeX : 1,
      y: rangeY ? (top - MINI_MARGIN) / rangeY : 1,
    })
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // Capture, not the bubbling variant: the expand Pressable covers the
        // whole box and claims the responder on touch down.
        onMoveShouldSetPanResponderCapture: (_evt, gesture) =>
          mini && (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6),
        onPanResponderMove: (_evt, gesture) => {
          frameRef.current?.setNativeProps({ style: clampToArea(gesture.dx, gesture.dy) })
        },
        // Keep the drag: the webview inside would otherwise take the touch
        // back on Android and end it early.
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_evt, gesture) => drop(gesture.dx, gesture.dy),
        // Ended by the system anyway: still stay where the box got to.
        onPanResponderTerminate: (_evt, gesture) => drop(gesture.dx, gesture.dy),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clampToArea and drop close over base and the room
    [base, rangeX, rangeY, mini],
  )

  const pageStyle = mini ? {
    position: 'absolute' as const,
    left: 0,
    top: 0,
    width: pageWidth,
    height: pageHeight,
    transformOrigin: 'top left' as const,
    transform: [{ translateX: -crop[0] * scale }, { translateY: -crop[1] * scale }, { scale }],
  } : { flex: 1 }
  const frameStyle = mini ? {
    position: 'absolute' as const,
    left: base.x,
    top: base.y,
    width: boxWidth,
    height: boxHeight,
    zIndex: 1,
    borderRadius: 8,
    overflow: 'hidden' as const,
    backgroundColor: '#000',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.42,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  } : { flex: 1 }
  const pagePadding = {
    backgroundColor: fullscreen ? '#000' : home ? '#08080a' : chromeColor,
    paddingTop: fullscreen ? 0 : insets.top,
    paddingBottom: fullscreen ? 0 : insets.bottom,
    paddingLeft: fullscreen ? 0 : insets.left,
    paddingRight: fullscreen ? 0 : insets.right,
  }

  return (
    <View ref={frameRef} style={frameStyle} {...(mini ? panResponder.panHandlers : {})}>
     <View pointerEvents={mini ? 'none' : 'auto'} style={[pageStyle, pagePadding]}>
       {!overlay && !chromeHidden && !chromelessService && (
        <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800" style={{ backgroundColor: home ? '#08080a' : chromeColor, borderBottomColor: home ? '#27272a' : undefined }}>
          <MaterialButton
            name="arrow-back"
            color={home ? '#f4f4f5' : undefined}
            onPress={() => {
              if (!home && state.canGoBack) void refs.current[activeId]?.goBack()
              else if (!home) showBrowserHome()
            }}
            accessibilityLabel={t('web.back')}
          />
          <MaterialButton
            name="arrow-forward"
            color={home ? '#f4f4f5' : undefined}
            disabled={home || !state.canGoForward}
            onPress={() => void refs.current[activeId]?.goForward()}
            accessibilityLabel={t('web.forward')}
          />
          <TextInput
            className={home ? 'h-10 flex-1 rounded-full bg-zinc-900 px-3 text-zinc-100' : 'h-10 flex-1 rounded-full bg-zinc-100 px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100'}
            value={address}
            placeholder={t('web.address')}
            placeholderTextColor="#71717a"
            onChangeText={setAddress}
            onFocus={() => {
              editingRef.current = true
            }}
            onBlur={() => {
              editingRef.current = false
            }}
            onSubmitEditing={() => go(address)}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            selectTextOnFocus
            accessibilityLabel={t('web.address')}
          />
          {!home && <MaterialButton
            name={state.loading ? 'close' : 'refresh'}
            onPress={() => void (state.loading ? refs.current[activeId]?.stop() : refs.current[activeId]?.reload())}
            accessibilityLabel={state.loading ? t('web.stop') : t('web.reload')}
          />}
          {!home && <MaterialButton
            name={isBookmarked ? 'bookmark' : 'bookmark-border'}
            disabled={!/^https?:\/\//i.test(state.url)}
            onPress={toggleBookmark}
            accessibilityLabel={t(isBookmarked ? 'web.removeBookmark' : 'web.addBookmark')}
          />}
          {!home && <MaterialButton
            name={!home && count > 0 ? 'play-circle' : 'play-circle-outline'}
            color={!home && count > 0 ? (scheme === 'dark' ? '#c7d2fe' : '#3730a3') : undefined}
            onPress={() => setStreamsOpen(true)}
            accessibilityLabel={t('web.streamsCount', { count: home ? 0 : count })}
            style={!home && count > 0 ? {
              borderRadius: 22,
              backgroundColor: scheme === 'dark' ? '#312e81' : '#e0e7ff',
            } : undefined}
          />}
          {!home && count > 0 ? (
            <NouText className="text-xs font-bold text-indigo-600 dark:text-indigo-300">{count}</NouText>
          ) : null}
          {castStatus.connected ? (
            <MaterialButton
              name="cast-connected"
              color={scheme === 'dark' ? '#c7d2fe' : '#3730a3'}
              onPress={() => setCastRemoteOpen(true)}
              accessibilityLabel={t('web.castRemote')}
            />
          ) : null}
          {home && <MaterialButton
            name="extension"
            color="#f4f4f5"
            onPress={() => ui$.webExtensionsOpen.set(true)}
            accessibilityLabel={t('web.extensions')}
          />}
          <Pressable onPress={showTabs} accessibilityRole="button" accessibilityLabel={t('web.openTabs', { count: visibleTabs.length })}
            className="h-11 w-11 items-center justify-center">
            <NouText className={`min-w-6 rounded-md border border-zinc-500 text-center text-sm font-bold ${home ? 'text-white' : ''}`}>{visibleTabs.length}</NouText>
          </Pressable>
        </View>
      )}
      {/* "Resume" is waiting: the film starts on its own once the page has found its stream. */}
      {resumeWaiting && resume && !overlay && !chromeHidden && !chromelessService && (
        <View className="flex-row items-center gap-2 border-b border-indigo-200 bg-indigo-50 px-3 py-2 dark:border-indigo-900 dark:bg-indigo-950">
          <ActivityIndicator size="small" color="#818cf8" />
          <NouText numberOfLines={2} className="flex-1 text-xs leading-4 text-indigo-900 dark:text-indigo-200">
            {resume.positionMs > 0
              ? t('web.resumeWaiting', { title: resume.pageTitle || resume.pageUrl, time: formatStreamTime(resume.positionMs) })
              : t('web.replayWaiting', { title: resume.pageTitle || resume.pageUrl })}
          </NouText>
          <Pressable
            onPress={() => webResume$.set(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('web.resumeCancel')}
            className="h-8 w-8 items-center justify-center rounded-full active:bg-indigo-100 dark:active:bg-indigo-900"
          >
            <MaterialIcons name="close" size={18} color="#4f46e5" />
          </Pressable>
        </View>
      )}
      <Modal visible={tabsOpen} onRequestClose={() => setTabsOpen(false)}>
        <View className="flex-1 bg-white dark:bg-zinc-950" style={{ paddingTop: insets.top }}>
          <View className="flex-row items-center px-2">
            <MaterialButton name="arrow-back" accessibilityLabel={t('web.back')} onPress={() => setTabsOpen(false)} />
            <NouText className="flex-1 text-lg font-bold">{t('web.openTabs', { count: visibleTabs.length })}</NouText>
            <MaterialButton name="add" onPress={addTab} accessibilityLabel={t('web.newTab')} />
            {visibleTabs.length > 1 && (
              <MaterialButton
                name="delete-sweep"
                color={scheme === 'dark' ? '#f87171' : '#dc2626'}
                onPress={closeAllTabs}
                accessibilityLabel={t('web.closeAllTabs')}
              />
            )}
          </View>
          <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6 }}>
            {visibleTabs.map(tab => {
              const label = tab.state.title || (tab.url === 'about:blank' ? 'PK Vidéocaster' : tab.url)
              const isPlaying = tabIsPlaying(tab)
              return <View key={tab.id} style={{ width: '50%', padding: 5 }}>
                <View
                  className={`overflow-hidden rounded-xl border ${tab.id === activeId || isPlaying ? 'border-indigo-500' : 'border-zinc-400'}`}
                  style={{ aspectRatio: 16 / 10, width: '100%', backgroundColor: '#e4e4e7' }}
                >
                  <Pressable
                    style={{ flex: 1 }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab.id === activeId }}
                    accessibilityLabel={isPlaying ? `${label} · ${t('web.tabPlaying')}` : label}
                    onPress={() => selectTab(tab)}
                  >
                    {previews[tab.id] ? (
                      <Image resizeMode="cover" style={StyleSheet.absoluteFill} source={{ uri: previews[tab.id] }} />
                    ) : (
                      <View style={StyleSheet.absoluteFill} className="items-center justify-center bg-zinc-100 dark:bg-zinc-800">
                        <MaterialIcons name="web" color="#777" size={30} />
                      </View>
                    )}
                    {isPlaying && (
                      <View className="absolute left-1 top-1 flex-row items-center rounded-full bg-indigo-700 px-2 py-1">
                        <MaterialIcons name="volume-up" size={16} color="white" />
                        <NouText className="ml-1 text-[10px] font-bold text-white">{t('web.tabPlaying')}</NouText>
                      </View>
                    )}
                    <View className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1">
                      <NouText numberOfLines={1} className="text-[11px] text-white">{label}</NouText>
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() => closeTab(tab.id)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={t('web.closeTab', { title: label })}
                    style={{
                      position: 'absolute',
                      top: 4,
                      right: 4,
                      width: 30,
                      height: 30,
                      borderRadius: 15,
                      backgroundColor: 'rgba(0,0,0,0.7)',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10,
                      elevation: 6,
                    }}
                  >
                    <MaterialIcons name="close" size={17} color="white" />
                  </Pressable>
                </View>
              </View>
            })}
          </ScrollView>
        </View>
      </Modal>
      <Modal visible={castRemoteOpen} transparent animationType="slide" onRequestClose={() => setCastRemoteOpen(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View className="rounded-t-3xl bg-white p-5 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 16 }}>
            <View className="flex-row items-center">
              <NouText className="flex-1 text-lg font-bold">{t('web.castRemote')}</NouText>
              <MaterialButton name="close" accessibilityLabel={t('web.close')} onPress={() => setCastRemoteOpen(false)} />
            </View>
            {!!castStatus.device && (
              <NouText className="text-xs text-zinc-500">{castStatus.device}</NouText>
            )}
            <NouText numberOfLines={2} className="py-2">{castStatus.title || t('web.castWaiting')}</NouText>
            {!castStatus.connected && <NouText>{t('web.castDisconnected')}</NouText>}
            {castStatus.connected && castStatus.loaded && <>
              <NouText className="text-center">{clock(castScrub ?? (castStatus.position || 0) / 1000)} / {clock((castStatus.duration || 0) / 1000)}</NouText>
              {castStatus.seekable && !!castStatus.duration && <View className="my-2 flex-row rounded-lg bg-zinc-800 px-3">
                <SeekBar current={castScrub ?? (castStatus.position || 0) / 1000} duration={castStatus.duration / 1000} onScrub={(value, committed) => {
                  setCastScrub(committed ? null : value)
                  if (committed) void PKWebModule.castControl('seek', value * 1000)
                }} />
              </View>}
              <View className="flex-row items-center justify-center">
                <MaterialButton name="replay-10" accessibilityLabel={t('web.castBack')} disabled={!castStatus.seekable} onPress={() => void PKWebModule.castControl('seek', (castStatus.position || 0) - 10000)} />
                <MaterialButton name={castStatus.playing ? 'pause' : 'play-arrow'} accessibilityLabel={castStatus.playing ? t('menus.pause', 'Pause') : t('menus.play', 'Play')} onPress={() => void PKWebModule.castControl(castStatus.playing ? 'pause' : 'play', 0)} />
                <MaterialButton name="forward-10" accessibilityLabel={t('web.castForward')} disabled={!castStatus.seekable} onPress={() => void PKWebModule.castControl('seek', (castStatus.position || 0) + 10000)} />
              </View>
              {(castStatus.volumeSupported || castStatus.muteSupported) && (
                <View className="mt-2 flex-row items-center gap-2 rounded-lg bg-zinc-100 px-3 py-1 dark:bg-zinc-800">
                  <Pressable
                    onPress={() => void PKWebModule.castControl('mute', castStatus.muted ? 0 : 1)}
                    disabled={!castStatus.muteSupported}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={t(castStatus.muted ? 'web.castUnmute' : 'web.castMute')}
                  >
                    <MaterialIcons name={castStatus.muted ? 'volume-off' : 'volume-up'} size={20} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                  </Pressable>
                  {castStatus.volumeSupported && (
                    <ValueSlider
                      value={castVolume ?? castStatus.volume ?? 1}
                      onChange={(value) => {
                        setCastVolume(value)
                        void PKWebModule.castControl('volume', value)
                      }}
                      label={t('web.castVolume')}
                    />
                  )}
                  <NouText className="w-9 text-right text-xs text-zinc-500">{Math.round((castVolume ?? castStatus.volume ?? 1) * 100)} %</NouText>
                </View>
              )}
              {castStatus.rateSupported && <View className="flex-row flex-wrap justify-center gap-2 py-2">
                {[0.5, 1, 1.25, 1.5, 2].map(speed => <Pressable key={speed} accessibilityRole="button" accessibilityState={{ selected: castStatus.rate === speed }} onPress={() => void PKWebModule.castControl('rate', speed)} className={`rounded-full px-3 py-2 ${castStatus.rate === speed ? 'bg-indigo-600' : 'bg-zinc-500'}`}>
                  <NouText className="text-white">{speed}×</NouText>
                </Pressable>)}
              </View>}
              {castStreams.length > 1 && (
                <View className="pt-2">
                  <NouText className="pb-1 text-xs font-semibold text-zinc-500">{t('web.castQuality')}</NouText>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                    {castStreams.map(video => {
                      const active = castStatus.url === video.url
                      return (
                        <Pressable
                          key={video.url}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            waitingForCast.current = video.url
                            void castWebStream(video, {
                              positionMs: castStatus.position || 0,
                              rate: castStatus.rate || 1,
                            }).then(result => {
                              if (!result.started && waitingForCast.current === video.url) waitingForCast.current = ''
                            })
                          }}
                          className={`rounded-full px-3 py-2 ${active ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                        >
                          <NouText className={`text-xs font-semibold ${active ? 'text-white' : ''}`}>
                            {video.label || streamLabel(video.url) || streamKind(video.url)}
                          </NouText>
                        </Pressable>
                      )
                    })}
                  </ScrollView>
                </View>
              )}
              <View className="mt-3 flex-row items-center justify-center">
                <Pressable
                  onPress={() => {
                    void PKWebModule.castControl('disconnect', 0)
                    setCastRemoteOpen(false)
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('web.castDisconnect')}
                  className="flex-row items-center gap-2 rounded-full bg-zinc-200 px-4 py-2 active:bg-zinc-300 dark:bg-zinc-800 dark:active:bg-zinc-700"
                >
                  <MaterialIcons name="cast" size={18} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                  <NouText className="text-sm">{t('web.castDisconnect')}</NouText>
                </Pressable>
              </View>
              <NouText className="pt-2 text-xs text-zinc-500">{t('web.castRemoteLimits')}</NouText>
            </>}
          </View>
        </View>
      </Modal>
      <Modal visible={streamsOpen} transparent statusBarTranslucent={fullscreen} navigationBarTranslucent={fullscreen}
        animationType="slide" onRequestClose={() => setStreamsOpen(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View className="max-h-[70%] rounded-t-3xl bg-white p-4 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 12 }}>
            <View className="flex-row items-center">
                <NouText className="flex-1 text-lg font-bold">{t('web.streamsCount', { count })}</NouText>
              {castStatus.connected && <MaterialButton name="cast-connected" accessibilityLabel={t('web.castRemote')} onPress={() => { setStreamsOpen(false); setCastRemoteOpen(true) }} />}
              <MaterialButton name="close" onPress={() => setStreamsOpen(false)} accessibilityLabel={t('web.close')} />
            </View>
            {/* The sheet takes the height of its list, capped at 70% of the screen. */}
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
              {!count && !pageHistory.length && <NouText className="py-4 text-zinc-500">{t('web.noStreams')}</NouText>}
              {players.map((player, index) => <Pressable key={player.url} accessibilityRole="button"
                className="my-1 rounded-xl bg-indigo-100 p-3 dark:bg-indigo-950" onPress={() => void openPlayer(player.url)}>
                <NouText className="font-bold">{t('web.sitePlayer')}{players.length > 1 ? ` · ${index + 1}` : ''}</NouText>
                <NouText numberOfLines={1} className="text-sm">{player.title}</NouText>
              </Pressable>)}
              {!!detectedVideos.length && <NouText className="pt-3 font-semibold">{t('web.directStreams')}</NouText>}
              {!!detectedVideos.length && (
                <NouText className="pb-1 text-xs text-zinc-500">{t('web.directStreamHint')}</NouText>
              )}
              {!!detectedVideos.length && castSupported && (
                <NouText className="pb-1 text-xs text-zinc-500">{t('web.castHint')}</NouText>
              )}
              {[...detectedVideos].reverse().map((video) => (
                <View key={video.url} className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
                  <Pressable accessibilityRole="button" className="flex-1 py-3" onPress={() => void playStream(video)}>
                    <View className="flex-row items-center gap-2">
                      <NouText className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        {streamKind(video.url)}
                      </NouText>
                      <NouText numberOfLines={1} className="flex-1 font-semibold">{video.label || video.title}</NouText>
                    </View>
                    <NouText numberOfLines={1} className="text-xs text-zinc-500">{video.url}</NouText>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void Share.share({ message: video.url }).catch(() => showToast(t('web.shareStreamFailed')))
                    }}
                    hitSlop={8}
                    className="ml-2 h-10 w-10 items-center justify-center rounded-full bg-zinc-100 active:bg-zinc-200 dark:bg-zinc-800 dark:active:bg-zinc-700"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.shareStream')}
                  >
                    <MaterialIcons name="share" size={18} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                  </Pressable>
                  <Pressable
                    onPress={() => downloadWebStream(video)}
                    hitSlop={8}
                    className="ml-2 h-10 w-10 items-center justify-center rounded-full bg-zinc-100 active:bg-zinc-200 dark:bg-zinc-800 dark:active:bg-zinc-700"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.download')}
                  >
                    <MaterialIcons name="download" size={18} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                  </Pressable>
                  {castSupported ? (
                    <Pressable
                      onPress={() => {
                        claimPlayback({ kind: 'cast', id: video.url })
                        waitingForCast.current = video.url
                        void castWebStream(video).then(result => { if (!result.started && waitingForCast.current === video.url) waitingForCast.current = '' })
                      }}
                      hitSlop={8}
                      className="ml-2 h-10 w-10 items-center justify-center rounded-full bg-zinc-100 active:bg-zinc-200 dark:bg-zinc-800 dark:active:bg-zinc-700"
                      accessibilityRole="button"
                      accessibilityLabel={t('web.cast')}
                    >
                      <MaterialIcons name="cast" size={18} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
              {/* Streams met on this page before: a page reload does not forget them. */}
              {!!pageHistory.length && <NouText className="pt-3 font-semibold">{t('web.pageStreams')}</NouText>}
              {!!pageHistory.length && (
                <NouText className="pb-1 text-xs text-zinc-500">{t('web.recentStreamsHint')}</NouText>
              )}
              {pageHistory.map((record) => (
                <View key={record.key} className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
                  <Pressable accessibilityRole="button" className="flex-1 py-3" onPress={() => void playRecord(record)}>
                    <View className="flex-row items-center gap-2">
                      <NouText className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {streamKind(record.streamUrl)}
                      </NouText>
                      <NouText numberOfLines={1} className="flex-1 font-semibold">{record.streamLabel || record.pageTitle}</NouText>
                    </View>
                    <NouText numberOfLines={1} className="text-xs text-zinc-500">
                      {isResumable(record)
                        ? t('web.resumeAt', { time: formatStreamTime(record.positionMs) })
                        : record.pageTitle || record.pageUrl}
                    </NouText>
                  </Pressable>
                  <Pressable
                    onPress={() => downloadWebStream({
                      url: record.streamUrl,
                      title: record.pageTitle,
                      referer: record.referer,
                      userAgent: record.userAgent,
                    })}
                    hitSlop={8}
                    className="ml-2 h-10 w-10 items-center justify-center rounded-full active:bg-zinc-100 dark:active:bg-zinc-800"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.download')}
                  >
                    <MaterialIcons name="download" size={18} color={scheme === 'dark' ? '#a1a1aa' : '#71717a'} />
                  </Pressable>
                  <Pressable
                    onPress={() => void removeWebStreamRecord(record.key)}
                    hitSlop={8}
                    className="ml-2 h-10 w-10 items-center justify-center rounded-full active:bg-zinc-100 dark:active:bg-zinc-800"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.historyRemove')}
                  >
                    <MaterialIcons name="close" size={18} color={scheme === 'dark' ? '#a1a1aa' : '#71717a'} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <View className="flex-1">
        {tabs.map((tab) => (
          <View
            key={tab.id}
            pointerEvents={tab.id === activeId ? 'auto' : 'none'}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              right: 0,
              bottom: 0,
              // A hidden tab is removed from the compositor entirely: leaving
              // it at opacity 0 kept every page's surface in every frame.
              display: tab.id === activeId ? 'flex' : 'none',
            }}
          >
            {(tab.id === activeId || loadedIds.current.has(tab.id)) && <PKWebView
              ref={(instance) => {
                refs.current[tab.id] = instance
              }}
              style={{ flex: 1 }}
              onNavigate={(event) => {
                const next = event.nativeEvent
                setTabs((current) =>
                  current.map((entry) =>
                    entry.id === tab.id
                      ? {
                          ...entry,
                          url: next.url,
                          state: next,
                          // A document that starts loading replaces the page and its streams;
                          // an address change alone (in-page navigation) keeps them.
                          detectedVideos: next.loading && !entry.state.loading ? [] : entry.detectedVideos,
                          fullscreenPlayer: next.loading && !entry.state.loading ? undefined : entry.fullscreenPlayer,
                        }
                      : entry,
                  ),
                )
                if (tab.id === activeIdRef.current && !editingRef.current && !homeRef.current) setAddress(next.url)
                if (tab.id === activeIdRef.current && next.loading) setChromeHidden(false)
              }}
              onOpenLink={(event) => {
                const url = event.nativeEvent.url
                if (!/^https?:\/\//i.test(url)) return
                const id = String(nextId.current++)
                const nextTab: BrowserTab = { id, url, state: { ...EMPTY, url, loading: true } }
                setTabs((current) => [...current, nextTab])
                activeIdRef.current = id
                setActiveId(id)
                setAddress(url)
                editingRef.current = false
                ui$.webHomeOpen.set(false)
                setChromeHidden(false)
              }}
              onMessage={(event) => {
                const message = event.nativeEvent
                if (message.type === 'scroll' && message.direction) {
                  if (tab.id === activeIdRef.current && !homeRef.current) setChromeHidden(message.direction === 'down')
                  return
                }
                if (message.type === 'site-state' && message.state && message.url) {
                  const id = message.url
                  try {
                    const incoming = JSON.parse(message.state) as Partial<Playback>
                    const box = Array.isArray(incoming.rect) && incoming.rect.length === 4
                      ? (incoming.rect.map(Number) as Rect)
                      : undefined
                    setPlayback((current) => {
                      const previous = current[id]
                      // The bar follows the finger: a report must not pull it back.
                      const keepCurrent = seekingRef.current && id === sitePlayerRef.current
                      return {
                        ...current,
                        [id]: {
                          tab: tab.id,
                          current: keepCurrent ? (previous?.current ?? 0) : Number(incoming.current) || 0,
                          duration: Number(incoming.duration) || 0,
                          buffered: bufferedRanges(incoming.buffered, Number(incoming.duration) || 0),
                          paused: incoming.paused ?? previous?.paused ?? true,
                          rate: typeof incoming.rate === 'number' ? incoming.rate : previous?.rate,
                          volume: typeof incoming.volume === 'number' ? incoming.volume : previous?.volume,
                          rect: box ?? previous?.rect,
                          pixels: typeof incoming.pixels === 'number' ? incoming.pixels : previous?.pixels,
                          top: typeof incoming.top === 'boolean' ? incoming.top : previous?.top,
                          at: Date.now(),
                        },
                      }
                    })
                    if (id === sitePlayerRef.current) {
                      if (typeof incoming.rate === 'number') setRate(incoming.rate)
                      if (typeof incoming.volume === 'number') setVolume(incoming.volume)
                    }
                  } catch { /* an older content script */ }
                  return
                }
                if ((message.type === 'site-fullscreen' || message.type === 'site-fullscreen-exit') && message.url) {
                  setTabs(current => current.map(entry => entry.id !== tab.id ? entry : {
                    ...entry,
                    fullscreenPlayer: message.type === 'site-fullscreen' ? message.url
                      : entry.fullscreenPlayer === message.url ? undefined : entry.fullscreenPlayer,
                  }))
                  return
                }
                if (message.type === 'site-audible' && message.url) {
                  setAudible(current => {
                    const prior = current[message.url!]
                    return {
                      ...current,
                      [message.url!]: {
                        tab: tab.id,
                        playing: message.playing === true,
                        muted: message.muted === true,
                        startedAt: message.playing && !(prior?.playing === true) ? Date.now() : prior?.startedAt ?? 0,
                      },
                    }
                  })
                  if (message.playing === true) {
                    // A page video takes the sound back from YouTube or the
                    // native player, and asks the other tabs to pause.
                    claimPlayback({ kind: 'web', id: `${tab.id}:${message.url}` })
                    void refs.current[tab.id]?.pauseOtherVideos().catch(() => undefined)
                  }
                  return
                }
                if ((message.type === 'site-player' || message.type === 'remove-player') && message.url) {
                  const player = { url: message.url, title: message.title || t('web.sitePlayer') }
                  setTabs(current => current.map(entry => {
                    if (entry.id !== tab.id) return entry
                    const others = (entry.players ?? []).filter(p => p.url !== player.url)
                    return message.type === 'site-player'
                      ? { ...entry, players: [...others, player] }
                      : {
                          ...entry, players: others,
                          fullscreenPlayer: entry.fullscreenPlayer === player.url ? undefined : entry.fullscreenPlayer,
                        }
                  }))
                  if (message.type === 'remove-player') {
                    setManualPlayer(current => current?.tab === tab.id && current.id === player.url ? undefined : current)
                    setPlayback(current => {
                      if (!(player.url in current)) return current
                      const next = { ...current }
                      delete next[player.url]
                      return next
                    })
                  }
                }
                if (message.type === 'download') showToast(t('web.downloadStarted'))
                if (message.type === 'video' && message.url) {
                  const found = {
                    url: message.url,
                    title: message.title || t('web.videoDetected'),
                    referer: message.referer,
                    cookies: message.cookies,
                    userAgent: message.userAgent,
                  }
                  setTabs((current) =>
                    current.map((entry) => {
                      if (entry.id !== tab.id) return entry
                      const existing = entry.detectedVideos ?? []
                      const group = streamGroup(found.url)
                      const index = existing.findIndex((video) => streamGroup(video.url) === group)
                      if (index >= 0) {
                        // One stream per server: the master or the higher quality replaces the variant.
                        const kept = preferStream(existing[index], found)
                        if (kept === existing[index]) return entry
                        const next = existing.slice()
                        next[index] = { ...kept, label: streamLabel(kept.url) }
                        return { ...entry, detectedVideos: next }
                      }
                      return { ...entry, detectedVideos: [...existing, { ...found, label: streamLabel(found.url) }].slice(-50) }
                    }),
                  )
                }
              }}
            />}
            {!mini && tab.id === activeId && state.loading && state.progress < 100 ? (
              <View className="absolute left-0 right-0 top-0 h-0.5 bg-zinc-200 dark:bg-zinc-800">
                <View className="h-full bg-red-600" style={{ width: `${Math.max(4, state.progress)}%` }} />
              </View>
            ) : null}
            {tab.id === activeId && home && <View style={StyleSheet.absoluteFill}><WebHome /></View>}
            {tab.id === activeId && extensionsOpen ? (
              <WebExtensions
                desktop={state.desktop}
                pageUrl={home ? '' : state.url}
                onDesktopMode={(enabled) => void refs.current[activeId]?.setDesktopMode(enabled)}
              />
            ) : null}
          </View>
        ))}
      </View>
      {overlay && !mini && <>
        <View
          pointerEvents={locked ? 'auto' : 'none'}
          style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${(1 - brightness) * 0.9})` }]}
          onStartShouldSetResponder={() => locked}
        />
        {/* Always in reach in fullscreen, controls folded or not: the way back to the page. */}
        {fullscreen && !locked && (
          <Pressable
            onPress={leavePlayer}
            accessibilityRole="button"
            accessibilityLabel={t('web.exitFullscreen')}
            className="absolute flex-row items-center gap-1.5 active:opacity-70"
            style={{
              left: insets.left + 10,
              top: insets.top + 12,
              backgroundColor: '#27272aE6',
              borderRadius: 999,
              paddingLeft: 10,
              paddingRight: 12,
              paddingVertical: 7,
            }}
          >
            <MaterialIcons name="fullscreen-exit" size={18} color="white" />
            <NouText className="text-xs font-semibold text-white">{t('web.exitFullscreen')}</NouText>
          </Pressable>
        )}
        {collapsed && !locked ? (
          <Pressable
            onPress={() => {
              setCollapsed(false)
              bump()
            }}
            accessibilityRole="button"
            accessibilityLabel={t('web.controlsShow')}
            style={{
              position: 'absolute',
              left: ytMini ? (fullscreen ? insets.left + 8 : 8) : undefined,
              right: ytMini ? undefined : (fullscreen ? insets.right + 8 : 8),
               bottom: fullscreen ? 8 : insets.bottom + 8,
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: '#27272aE6',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="unfold-more" size={22} color="white" />
          </Pressable>
        ) : (
        <View style={{
          position: 'absolute',
           left: fullscreen ? insets.left + 8 : 8,
           right: ytMini ? MINI_MAX_WIDTH + MINI_MARGIN * 2 + 8 : (fullscreen ? insets.right + 8 : 8),
           bottom: fullscreen ? 8 : insets.bottom + 8,
          backgroundColor: '#27272aF2',
          borderRadius: 14,
          paddingHorizontal: 10,
          paddingVertical: 4,
        }}>
          {!locked && sitePlayer && (panel === 'brightness' || panel === 'volume') && (
            <View className="flex-row items-center gap-2 px-1">
              <MaterialIcons
                name={panel === 'brightness' ? 'brightness-6' : volume === 0 ? 'volume-off' : 'volume-up'}
                size={18}
                color="white"
              />
              <ValueSlider
                value={panel === 'brightness' ? brightness : volume}
                label={panel === 'brightness' ? t('web.brightness') : t('web.volume')}
                onChange={(value) => {
                  if (panel === 'brightness') {
                    setBrightness(value)
                  } else {
                    setVolume(value)
                    void control(sitePlayer, 'volume', value)
                  }
                }}
              />
              <NouText style={{ color: 'white', width: 44, textAlign: 'right' }} className="text-[11px]">
                {Math.round((panel === 'brightness' ? brightness : volume) * 100)} %
              </NouText>
            </View>
          )}
           {!locked && sitePlayer && (panel === 'speed' || panel === 'resize') && (
             <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
               {panel === 'speed' ? PLAYBACK_RATES.map(option => (
                 <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: rate === option }}
                   className="min-h-11 justify-center rounded px-2"
                   style={{ backgroundColor: rate === option ? '#4338ca' : undefined }}
                   onPress={() => { bump(); setRate(option); setPanel('none'); void control(sitePlayer, 'speed', option) }}>
                   <NouText style={{ color: 'white' }}>{option}×</NouText>
                 </Pressable>
               )) : VIDEO_RESIZE_MODES.map(option => (
                 <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: resizeMode === option }}
                   className="min-h-11 justify-center rounded px-2"
                   style={{ backgroundColor: resizeMode === option ? '#4338ca' : undefined }}
                   onPress={() => { bump(); settings$.playerResizeMode.set(option); setPanel('none') }}>
                   <NouText style={{ color: 'white' }}>{t(`settings.playerResize.${option}`)}</NouText>
                 </Pressable>
               ))}
             </ScrollView>
           )}
           {!locked && sitePlayer && (
             <View className="flex-row items-center">
               <MaterialButton name={progress.paused ? 'play-arrow' : 'pause'} color="white"
                 accessibilityLabel={t(progress.paused ? 'web.play' : 'web.pause')}
                 onPress={() => { bump(); void control(sitePlayer, progress.paused ? 'play' : 'pause') }} />
               <NouText style={{ color: 'white', width: 36 }} className="text-[10px]">{clock(progress.current)}</NouText>
               <SeekBar
                 current={progress.current}
                 duration={progress.duration}
                 buffered={progress.buffered}
                 onScrub={(value, committed) => {
                   // The bar follows the finger; only the release moves the video.
                   seekingRef.current = !committed
                   const id = sitePlayer
                   if (!committed) {
                     setPlayback((current) => ({
                       ...current,
                       [id]: { ...(current[id] ?? INITIAL_PROGRESS), tab: activeId, current: value, at: Date.now() },
                     }))
                   } else if (id) {
                     bump()
                     void control(id, 'seek', value)
                   }
                 }}
               />
               <NouText style={{ color: 'white', width: 36, textAlign: 'right' }} className="text-[10px]">
                {clock(progress.duration)}
               </NouText>
             </View>
           )}
           <View className="flex-row flex-wrap items-center justify-end">
             {!locked && sitePlayer && <>
               <Pressable accessibilityRole="button" accessibilityLabel={t('web.speed')} className="h-9 min-w-11 items-center justify-center"
                 onPress={() => { bump(); setPanel(panel === 'speed' ? 'none' : 'speed') }}>
                 <NouText style={{ color: 'white' }}>{rate}×</NouText>
               </Pressable>
               <MaterialButton name="aspect-ratio" color={panel === 'resize' ? '#c7d2fe' : 'white'}
                 accessibilityLabel={t('settings.playerResize.label')}
                 onPress={() => { bump(); setPanel(panel === 'resize' ? 'none' : 'resize') }} />
               <MaterialButton
                 name="brightness-6"
                 color={panel === 'brightness' ? '#c7d2fe' : 'white'}
                 accessibilityLabel={t('web.brightness')}
                 onPress={() => {
                   bump()
                   setPanel(panel === 'brightness' ? 'none' : 'brightness')
                 }}
               />
               <MaterialButton
                 name={volume === 0 ? 'volume-off' : 'volume-up'}
                 color={panel === 'volume' ? '#c7d2fe' : 'white'}
                 accessibilityLabel={t('web.volume')}
                 onPress={() => {
                   bump()
                   setPanel(panel === 'volume' ? 'none' : 'volume')
                 }}
               />
             </>}
             {!locked && <>
               {count > 0 && <MaterialButton name="video-library" color="white" accessibilityLabel={t('web.streamsCount', { count })}
                 onPress={() => { bump(); setPanel('none'); setStreamsOpen(true) }} />}
               <MaterialButton name="picture-in-picture-alt" color="white" disabled={!miniReady} accessibilityLabel={t('web.minimize')}
                 onPress={() => { setPanel('none'); leaveWebBrowser() }} />
               <MaterialButton name="unfold-less" color="white" accessibilityLabel={t('web.controlsHide')}
                 onPress={() => { bump(); setCollapsed(true) }} />
             <MaterialButton name="close" color="white" accessibilityLabel={t('web.closeMenu')} onPress={leavePlayer} />
           </>}
            {!!sitePlayer && <MaterialButton name={locked ? 'lock' : 'lock-open'} color="white" accessibilityLabel={t(locked ? 'web.unlock' : 'web.lock')}
              onPress={() => { bump(); setPanel('none'); setLocked(!locked) }} />}
          </View>
        </View>
        )}
      </>}
     </View>
      {mini && <>
        {/* Over the page, so the site never sees these taps. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={() => ui$.webMini.set(false)}
          accessibilityRole="button" accessibilityLabel={t('web.expandVideo')} />
        {!!sitePlayer && (
          <Pressable style={[miniButton, { left: 6 }]} onPress={() => void control(sitePlayer, progress.paused ? 'play' : 'pause')}
            accessibilityRole="button" accessibilityLabel={t(progress.paused ? 'web.play' : 'web.pause')}>
            <MaterialIcons name={progress.paused ? 'play-arrow' : 'pause'} size={18} color="#fff" />
          </Pressable>
        )}
        <Pressable style={[miniButton, { right: 6 }]} onPress={closeWebBrowser} accessibilityRole="button" accessibilityLabel={t('web.close')}>
          <MaterialIcons name="close" size={18} color="#fff" />
        </Pressable>
      </>}
      {shareChipVisible && <ShareChip url={shareUrl} title={state.title} />}
    </View>
  )
}
