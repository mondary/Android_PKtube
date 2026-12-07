import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Image, Modal, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import PKWebModule, { PKWebView, type PKWebViewRef, type PKWebState } from '@/modules/pk-web'
import { ui$, updateUrl } from '@/states/ui'
import { settings$ } from '@/states/settings'
import { retryNativeViewCall } from '@/lib/native-view-call'
import { closeWebBrowser, ensureAdBlocker, ensureSponsorBlock, toWebAddress, WEB_HOME } from '@/lib/web'
import { showToast } from '@/lib/toast'
import { MaterialButton } from '../button/IconButtons'
import { WebExtensions } from './WebExtensions'
import { WebHome } from './WebHome'
import { ServiceSelector } from './ServiceSelector'
import { NouText } from '../NouText'
import { t } from 'i18next'
import { isAndroid } from '@/lib/utils'
import { toYouTubeWatchUrl } from '@/lib/youtube-watch-url'
import { setPlayerFullscreenAllowed } from '@/lib/split-view'
import { StatusBar } from 'expo-status-bar'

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
}
type PlayerProgress = { current: number; duration: number }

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
  onScrub,
}: {
  current: number
  duration: number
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
type BrowserTab = {
  id: string
  url: string
  state: PKWebState
  detectedVideos?: DetectedVideo[]
  players?: DetectedVideo[]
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

export const WebBrowser = () => {
  const open = useValue(ui$.webOpen)
  const visited = useValue(ui$.webRequest) > 0
  if (!isAndroid) return null
  return <>
    {(visited || open) && <View style={[StyleSheet.absoluteFill, { display: open ? 'flex' : 'none', zIndex: 11 }]}>
      <WebBrowserPage open={open} />
    </View>}
    {!open && <ServiceSelector />}
  </>
}

function WebBrowserPage({ open }: { open: boolean }) {
  const request = useValue(ui$.webRequest)
  const target = useValue(ui$.webUrl)
  const extensionsOpen = useValue(ui$.webExtensionsOpen)
  const bookmarks = useValue(settings$.webBookmarks)
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const nextId = useRef(2)
  const activeIdRef = useRef('1')
  const editingRef = useRef(false)
  const loadedIds = useRef(new Set<string>())
  const refs = useRef<Record<string, PKWebViewRef | null>>({})
  const tabsRef = useRef<BrowserTab[]>([])
  const closeTabRef = useRef<(id: string) => void>(() => undefined)
  const [tabs, setTabs] = useState<BrowserTab[]>([
    { id: '1', url: 'about:blank', state: EMPTY },
  ])
  const [activeId, setActiveId] = useState('1')
  const [address, setAddress] = useState(target)
  const [streamsOpen, setStreamsOpen] = useState(false)
  const [tabsOpen, setTabsOpen] = useState(false)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [sitePlayer, setSitePlayer] = useState('')
  const [locked, setLocked] = useState(false)
  const [rate, setRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [dim, setDim] = useState(0)
  const [progress, setProgress] = useState<PlayerProgress>({ current: 0, duration: 0 })
  const [brightness, setBrightness] = useState(1)
  const [panel, setPanel] = useState<'none' | 'brightness' | 'volume'>('none')
  const [collapsed, setCollapsed] = useState(false)
  const [touched, setTouched] = useState(0)
  const bump = () => setTouched(Date.now())
  const sitePlayerRef = useRef('')
  const seekingRef = useRef(false)
  const [chromeHidden, setChromeHidden] = useState(false)

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0]
  // The start page is the tab that has no address yet. Deriving it from the
  // tab keeps it right whatever a modal does to the shared flags.
  const home = (activeTab?.url ?? 'about:blank') === 'about:blank'
  const homeRef = useRef(home)
  const detectedVideos = activeTab?.detectedVideos ?? []
  const players = activeTab?.players ?? []
  const count = detectedVideos.length || players.length
  const state = activeTab?.state ?? EMPTY
  const stateRef = useRef(state)
  const tabIds = tabs.map((tab) => tab.id).join(',')

  // The browser owns the whole window: the layout drops its status and
  // navigation-bar stripes so a fullscreen video leaves no white strip.
  useEffect(() => {
    ui$.webImmersive.set(open)
    // A video behind the browser must not take the screen on rotation.
    setPlayerFullscreenAllowed(!open)
    return () => {
      ui$.webImmersive.set(false)
      setPlayerFullscreenAllowed(true)
    }
  }, [open])

  // A fullscreen page player gets the whole screen, system bars included.
  useEffect(() => {
    void PKWebModule.setFullscreenBars(open && state.fullscreen).catch(() => undefined)
  }, [open, state.fullscreen])
  useEffect(() => () => {
    void PKWebModule.setFullscreenBars(false).catch(() => undefined)
  }, [])

  // The tab panel and the stream sheet are separate windows on Android: they
  // have to be closed here, or closing the browser leaves them on screen.
  useEffect(() => {
    if (open) return
    const id = sitePlayerRef.current
    if (id) void refs.current[activeIdRef.current]?.controlVideo(id, 'release', 0).catch(() => false)
    setTabsOpen(false)
    setStreamsOpen(false)
    setSitePlayer('')
    setPanel('none')
    setProgress({ current: 0, duration: 0 })
  }, [open])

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
        if (active) setPreviews(current => ({ ...current, [activeId]: image }))
      }).catch(() => {})
    }, 500)
    return () => { active = false; clearTimeout(timer) }
  }, [activeId, open, home, state.loading, state.url])

  useEffect(() => {
    void ensureAdBlocker()
    void ensureSponsorBlock()
    // Let Mozilla's store supply upstream updates instead of maintaining add-ons in PKTube.
    void PKWebModule.updateExtensions().catch(() => undefined)
  }, [])

  useEffect(() => {
    void PKWebModule.setPreferredColorScheme(scheme === 'dark' ? 'dark' : 'light').catch(() => undefined)
  }, [scheme])

  useEffect(() => {
    for (const tab of tabs) {
      if (loadedIds.current.has(tab.id) || !refs.current[tab.id] || !tab.url || tab.url === 'about:blank') continue
      loadedIds.current.add(tab.id)
      retryNativeViewCall(
        () => refs.current[tab.id]?.loadUrl(tab.url),
        () => !refs.current[tab.id],
      )
    }
  }, [tabs, tabIds])

  useEffect(() => {
    if (!open) return
    setSitePlayer('')
    setTabsOpen(false)
    // One tab per service: asking for one that is already open returns to it.
    const key = target || 'about:blank'
    const currentTabs = tabsRef.current
    const existing = currentTabs.find(tab => (tab.service ?? tab.url) === key)
    if (existing) { selectTab(existing); return }
    const current = currentTabs.find(tab => tab.id === activeIdRef.current)
    if (current && current.url !== 'about:blank') {
      const id = String(nextId.current++)
      setTabs(tabs => [...tabs, { id, url: key, service: key, state: EMPTY }])
      setActiveId(id)
    } else {
      setTabs(tabs => tabs.map(tab => tab.id === activeIdRef.current ? { ...tab, url: key, service: key } : tab))
    }
    ui$.webHomeOpen.set(key === 'about:blank')
    setAddress(key === 'about:blank' ? '' : key)
  }, [request, open, target])

  // Back goes up the active tab's history; at its start it closes that tab.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!open) return false
      if (sitePlayer) { setSitePlayer(''); return true }
      if (ui$.webExtensionsOpen.get()) {
        ui$.webExtensionsOpen.set(false)
        return true
      }
      const current = stateRef.current
      if (home) {
        // The start page has no history of its own: Back leaves the tab.
        if (tabsRef.current.length > 1) closeTabRef.current(activeIdRef.current)
        else closeWebBrowser()
        return true
      }
      if (current.fullscreen) {
        void refs.current[activeIdRef.current]?.exitFullscreen()
        return true
      }
      if (current.canGoBack) {
        void refs.current[activeIdRef.current]?.goBack()
        return true
      }
      if (tabsRef.current.length > 1) {
        closeTabRef.current(activeIdRef.current)
        return true
      }
      closeWebBrowser()
      return true
    })
    return () => subscription.remove()
  }, [open, home, sitePlayer])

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
    ui$.webHomeOpen.set(false)
    const id = String(nextId.current++)
    setTabs((current) => [...current, { id, url: WEB_HOME, state: EMPTY }])
    setActiveId(id)
    setAddress(WEB_HOME)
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
    if (current.length === 1) {
      const replacement = { id: String(nextId.current++), url: WEB_HOME, state: EMPTY }
      setTabs([replacement])
      setActiveId(replacement.id)
      setAddress(WEB_HOME)
      editingRef.current = false
      return
    }
    const remaining = current.filter((tab) => tab.id !== id)
    setTabs(remaining)
    if (activeIdRef.current === id) {
      const next = remaining[Math.min(index, remaining.length - 1)]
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
    showToast(t(existing ? 'web.bookmarkRemoved' : 'web.bookmarkAdded'))
  }

  const isBookmarked = Boolean(state.url && bookmarks.some((bookmark) => bookmark.url === state.url))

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
    sitePlayerRef.current = sitePlayer
  }, [sitePlayer])

  const openPlayer = async (id: string) => {
    if (!await control(id, 'open')) { showToast(t('web.playerError')); return }
    setLocked(false)
    setDim(0)
    setRate(1)
    setVolume(1)
    setProgress({ current: 0, duration: 0 })
    setBrightness(1)
    setPanel('none')
    setCollapsed(false)
    setSitePlayer(id)
    setStreamsOpen(false)
  }

  // The panel covers the page's own controls; it folds away when left alone.
  useEffect(() => {
    if (!sitePlayer || collapsed || locked || panel !== 'none') return
    const timer = setTimeout(() => setCollapsed(true), 8000)
    return () => clearTimeout(timer)
  }, [sitePlayer, collapsed, locked, panel, touched])

  const leavePlayer = () => {
    if (state.fullscreen) void refs.current[activeId]?.exitFullscreen()
    if (sitePlayer) void control(sitePlayer, 'release')
    setSitePlayer('')
    setPanel('none')
    setProgress({ current: 0, duration: 0 })
  }

  useEffect(() => {
    stateRef.current = state
    homeRef.current = home
    tabsRef.current = tabs
    activeIdRef.current = activeId
    closeTabRef.current = closeTab
  }, [state, tabs, activeId, closeTab, home])

  return (
    <View
      className="flex-1 bg-white dark:bg-zinc-950"
      style={{
        paddingTop: state.fullscreen ? 0 : insets.top,
        paddingBottom: state.fullscreen ? 0 : insets.bottom,
      }}
    >
      <StatusBar hidden={open && state.fullscreen} />
      {!state.fullscreen && !sitePlayer && !chromeHidden && (
        <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
          <MaterialButton
            name="arrow-back"
            onPress={() => {
              if (!home && state.canGoBack) void refs.current[activeId]?.goBack()
              else closeWebBrowser()
            }}
            accessibilityLabel={t('web.back')}
          />
          <TextInput
            className="h-10 flex-1 rounded-full bg-zinc-100 px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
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
          <MaterialButton
            name={state.loading ? 'close' : 'refresh'}
            disabled={home}
            onPress={() => void (state.loading ? refs.current[activeId]?.stop() : refs.current[activeId]?.reload())}
            accessibilityLabel={state.loading ? t('web.stop') : t('web.reload')}
          />
          <MaterialButton
            name={isBookmarked ? 'bookmark' : 'bookmark-border'}
            disabled={home || !/^https?:\/\//i.test(state.url)}
            onPress={toggleBookmark}
            accessibilityLabel={t(isBookmarked ? 'web.removeBookmark' : 'web.addBookmark')}
          />
          <MaterialButton
            name="play-circle-outline"
            disabled={home}
            onPress={() => setStreamsOpen(true)}
            accessibilityLabel={t('web.streamsCount', { count: home ? 0 : count })}
          />
          {!home && count > 0 ? (
            <NouText className="text-xs font-bold text-indigo-600">{count}</NouText>
          ) : null}
          <MaterialButton
            name="extension"
            onPress={() => ui$.webExtensionsOpen.set(true)}
            accessibilityLabel={t('web.extensions')}
          />
          <Pressable onPress={showTabs} accessibilityRole="button" accessibilityLabel={t('web.openTabs', { count: tabs.length })}
            className="h-11 w-11 items-center justify-center">
            <NouText className="min-w-6 rounded-md border border-zinc-500 text-center text-sm font-bold">{tabs.length}</NouText>
          </Pressable>
        </View>
      )}
      <Modal visible={tabsOpen} onRequestClose={() => setTabsOpen(false)}>
        <View className="flex-1 bg-white dark:bg-zinc-950" style={{ paddingTop: insets.top }}>
          <View className="flex-row items-center px-2">
            <MaterialButton name="arrow-back" accessibilityLabel={t('web.back')} onPress={() => setTabsOpen(false)} />
            <NouText className="flex-1 text-lg font-bold">{t('web.openTabs', { count: tabs.length })}</NouText>
            <MaterialButton name="add" onPress={addTab} accessibilityLabel={t('web.newTab')} />
            <MaterialButton name="close" onPress={closeWebBrowser} accessibilityLabel={t('web.close')} />
          </View>
          <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6 }}>
            {tabs.map(tab => {
              const label = tab.state.title || (tab.url === 'about:blank' ? 'PK Vidéocaster' : tab.url)
              return <View key={tab.id} style={{ width: '50%', padding: 5 }}>
                <View
                  className={`overflow-hidden rounded-xl border ${tab.id === activeId ? 'border-indigo-500' : 'border-zinc-400'}`}
                  style={{ aspectRatio: 16 / 10, width: '100%', backgroundColor: '#e4e4e7' }}
                >
                  <Pressable
                    style={{ flex: 1 }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab.id === activeId }}
                    accessibilityLabel={label}
                    onPress={() => selectTab(tab)}
                  >
                    {previews[tab.id] ? (
                      <Image resizeMode="cover" style={StyleSheet.absoluteFill} source={{ uri: previews[tab.id] }} />
                    ) : (
                      <View style={StyleSheet.absoluteFill} className="items-center justify-center bg-zinc-100 dark:bg-zinc-800">
                        <MaterialIcons name="web" color="#777" size={30} />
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
      <Modal visible={streamsOpen} transparent animationType="slide" onRequestClose={() => setStreamsOpen(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View className="max-h-[70%] rounded-t-3xl bg-white p-4 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 12 }}>
            <View className="flex-row items-center">
               <NouText className="flex-1 text-lg font-bold">{t('web.streamsCount', { count })}</NouText>
              <MaterialButton name="close" onPress={() => setStreamsOpen(false)} accessibilityLabel={t('web.close')} />
            </View>
            {/* The sheet takes the height of its list, capped at 70% of the screen. */}
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
              {!count && <NouText className="py-4 text-zinc-500">{t('web.noStreams')}</NouText>}
              {players.map((player, index) => <Pressable key={player.url} accessibilityRole="button"
                className="my-1 rounded-xl bg-indigo-100 p-3 dark:bg-indigo-950" onPress={() => void openPlayer(player.url)}>
                <NouText className="font-bold">{t('web.sitePlayer')}{players.length > 1 ? ` · ${index + 1}` : ''}</NouText>
                <NouText numberOfLines={1} className="text-sm">{player.title}</NouText>
              </Pressable>)}
              {!!detectedVideos.length && <NouText className="pt-3 font-semibold">{t('web.directStreams')}</NouText>}
              {!!detectedVideos.length && (
                <NouText className="pb-1 text-xs text-zinc-500">{t('web.directStreamHint')}</NouText>
              )}
              {[...detectedVideos].reverse().map((video) => (
                <Pressable key={video.url} className="border-b border-zinc-200 py-3 dark:border-zinc-800" onPress={() => {
                  setStreamsOpen(false)
                  if (/^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtu\.be)\//i.test(video.url)) {
                    closeWebBrowser()
                    updateUrl(toYouTubeWatchUrl(video.url))
                  } else {
                    void PKWebModule.playVideo(
                      video.url,
                      video.referer || state.url,
                      video.userAgent || '',
                      video.cookies || '',
                      settings$.playerResizeMode.peek(),
                    )
                      .then((result) => {
                        // Remember the display mode picked inside the player.
                        if (result?.resizeMode && result.resizeMode !== settings$.playerResizeMode.peek()) {
                          settings$.playerResizeMode.set(result.resizeMode as 'fit' | 'zoom' | 'fill')
                        }
                        // The stream needs the site's session (cookies, DRM, MSE):
                        // fall back to the player the page already has.
                        if (result?.started === false && players.length) {
                          showToast(t('web.playerFallback'))
                          void openPlayer(players[0].url)
                        }
                      })
                      .catch(() => showToast(t('web.playerError')))
                  }
                }}>
                  <View className="flex-row items-center gap-2">
                    <NouText className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {streamKind(video.url)}
                    </NouText>
                    <NouText numberOfLines={1} className="flex-1 font-semibold">{video.title}</NouText>
                  </View>
                  <NouText numberOfLines={1} className="text-xs text-zinc-500">{video.url}</NouText>
                </Pressable>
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
              opacity: tab.id === activeId ? 1 : 0,
            }}
          >
            <PKWebView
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
                        }
                      : entry,
                  ),
                )
                 if (tab.id === activeIdRef.current && !editingRef.current && !homeRef.current) setAddress(next.url)
                 if (tab.id === activeIdRef.current && next.loading) setChromeHidden(false)
              }}
              onMessage={(event) => {
                const message = event.nativeEvent
                if (message.type === 'scroll' && message.direction) {
                  if (tab.id === activeIdRef.current && !homeRef.current) setChromeHidden(message.direction === 'down')
                  return
                }
                if (message.type === 'site-state' && message.state) {
                  if (message.url === sitePlayerRef.current && !seekingRef.current) {
                    try {
                      const state = JSON.parse(message.state) as { current?: number; duration?: number }
                      setProgress({
                        current: Number(state.current) || 0,
                        duration: Number(state.duration) || 0,
                      })
                    } catch { /* an older content script */ }
                  }
                  return
                }
                if ((message.type === 'site-player' || message.type === 'remove-player') && message.url) {
                  const player = { url: message.url, title: message.title || t('web.sitePlayer') }
                  setTabs(current => current.map(entry => {
                    if (entry.id !== tab.id) return entry
                    const others = (entry.players ?? []).filter(p => p.url !== player.url)
                    return { ...entry, players: message.type === 'site-player' ? [...others, player] : others }
                  }))
                  if (message.type === 'remove-player') {
                    setSitePlayer(current => current === player.url ? '' : current)
                    setProgress({ current: 0, duration: 0 })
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
                      if (existing.some((video) => video.url === found.url)) return entry
                      return { ...entry, detectedVideos: [...existing, found].slice(-50) }
                    }),
                  )
                }
              }}
            />
            {tab.id === activeId && state.loading && state.progress < 100 ? (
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
      {open && <ServiceSelector hidden={!!sitePlayer || state.fullscreen || extensionsOpen} />}
      {state.fullscreen && !sitePlayer && players.length > 0 &&
        <MaterialButton style={{ position: 'absolute', top: insets.top, right: 8, backgroundColor: '#27272a', borderRadius: 22 }}
          name="tune" color="white" accessibilityLabel={t('web.sitePlayer')} onPress={() => setStreamsOpen(true)} />}
      {!!sitePlayer && <>
        <View
          pointerEvents={locked ? 'auto' : 'none'}
          style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${(1 - brightness) * 0.9})` }]}
          onStartShouldSetResponder={() => locked}
        />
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
              right: 8,
              bottom: state.fullscreen ? 8 : insets.bottom + 8,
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
          left: 8,
          right: 8,
          bottom: state.fullscreen ? 8 : insets.bottom + 8,
          backgroundColor: '#27272aF2',
          borderRadius: 14,
          paddingHorizontal: 10,
          paddingVertical: 4,
        }}>
          {!locked && panel !== 'none' && (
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
          {!locked && (
            <View className="flex-row items-center">
              <NouText style={{ color: 'white', width: 36 }} className="text-[10px]">{clock(progress.current)}</NouText>
              <SeekBar
                current={progress.current}
                duration={progress.duration}
                onScrub={(value, committed) => {
                  // The bar follows the finger; only the release moves the video.
                  seekingRef.current = !committed
                  setProgress((state) => ({ ...state, current: value }))
                  if (committed) {
                    bump()
                    void control(sitePlayer, 'seek', value)
                  }
                }}
              />
              <NouText style={{ color: 'white', width: 36, textAlign: 'right' }} className="text-[10px]">
                {clock(progress.duration)}
              </NouText>
            </View>
          )}
          <View className="flex-row items-center justify-end">
            {!locked && <>
              <Pressable accessibilityRole="button" accessibilityLabel={t('web.speed')} className="h-9 min-w-11 items-center justify-center"
                onPress={() => {
                  const next = [0.5, 0.75, 1, 1.25, 1.5, 2].find(n => n > rate) ?? 0.5
                  bump(); setRate(next); void control(sitePlayer, 'speed', next)
                }}><NouText style={{ color: 'white' }}>{rate}×</NouText></Pressable>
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
              <MaterialButton name="unfold-less" color="white" accessibilityLabel={t('web.controlsHide')}
                onPress={() => { bump(); setCollapsed(true) }} />
              <MaterialButton name="close" color="white" accessibilityLabel={t('web.closeMenu')} onPress={leavePlayer} />
            </>}
            <MaterialButton name={locked ? 'lock' : 'lock-open'} color="white" accessibilityLabel={t(locked ? 'web.unlock' : 'web.lock')}
              onPress={() => { bump(); setLocked(!locked) }} />
          </View>
        </View>
        )}
      </>}
    </View>
  )
}
