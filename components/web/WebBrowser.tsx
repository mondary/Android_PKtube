import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Modal, Pressable, ScrollView, TextInput, View, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import PKWebModule, { PKWebView, type PKWebViewRef, type PKWebState } from '@/modules/pk-web'
import { ui$, updateUrl } from '@/states/ui'
import { settings$ } from '@/states/settings'
import { retryNativeViewCall } from '@/lib/native-view-call'
import { closeWebBrowser, ensureAdBlocker, toWebAddress, WEB_HOME } from '@/lib/web'
import { showToast } from '@/lib/toast'
import { MaterialButton } from '../button/IconButtons'
import { WebExtensions } from './WebExtensions'
import { WebHome } from './WebHome'
import { ServiceSelector } from './ServiceSelector'
import { NouText } from '../NouText'
import { t } from 'i18next'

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

type DetectedVideo = { url: string; title: string }
type BrowserTab = {
  id: string
  url: string
  state: PKWebState
  detectedVideos?: DetectedVideo[]
}

/** Short technical label shown before each stream, e.g. HLS, DASH, MP4. */
const streamKind = (url: string) => {
  const path = url.split(/[?#]/)[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'HLS'
  if (path.endsWith('.mpd')) return 'DASH'
  return path.slice(path.lastIndexOf('.') + 1).toUpperCase()
}

export const WebBrowser = () => {
  const open = useValue(ui$.webOpen)
  const home = useValue(ui$.webHomeOpen)
  if (!open) return null
  return (
    <Modal visible animationType="slide" onRequestClose={closeWebBrowser} statusBarTranslucent>
      <View className="flex-1">
        <View
          className="flex-1"
          pointerEvents={home ? 'none' : 'auto'}
          style={{ opacity: home ? 0 : 1 }}
        >
          <WebBrowserPage />
        </View>
        {home ? (
          <View className="absolute inset-0">
            <WebHome />
          </View>
        ) : null}
      </View>
    </Modal>
  )
}

function WebBrowserPage() {
  const target = useValue(ui$.webUrl)
  const extensionsOpen = useValue(ui$.webExtensionsOpen)
  const bookmarks = useValue(settings$.webBookmarks)
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const nextId = useRef(2)
  const initialTarget = useRef(target)
  const activeIdRef = useRef('1')
  const editingRef = useRef(false)
  const loadedIds = useRef(new Set<string>())
  const refs = useRef<Record<string, PKWebViewRef | null>>({})
  const tabsRef = useRef<BrowserTab[]>([])
  const closeTabRef = useRef<(id: string) => void>(() => undefined)
  const [tabs, setTabs] = useState<BrowserTab[]>([
    { id: '1', url: target || 'about:blank', state: EMPTY },
  ])
  const [activeId, setActiveId] = useState('1')
  const [address, setAddress] = useState(target)
  const [streamsOpen, setStreamsOpen] = useState(false)

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0]
  const detectedVideos = activeTab?.detectedVideos ?? []
  const state = activeTab?.state ?? EMPTY
  const stateRef = useRef(state)
  const tabIds = tabs.map((tab) => tab.id).join(',')

  useEffect(() => {
    void ensureAdBlocker()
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
        () => !tabs.some((current) => current.id === tab.id),
      )
    }
  }, [tabs, tabIds])

  useEffect(() => {
    if (!target || target === initialTarget.current) return
    initialTarget.current = target
    const id = activeIdRef.current
    void refs.current[id]?.loadUrl(target)
  }, [target])

  // Back goes up the active tab's history; at its start it closes that tab.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (ui$.webExtensionsOpen.get()) {
        ui$.webExtensionsOpen.set(false)
        return true
      }
      const current = stateRef.current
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
  }, [])

  const go = (value: string) => {
    const url = toWebAddress(value)
    setAddress(url)
    editingRef.current = false
    void refs.current[activeId]?.loadUrl(url)
  }

  const addTab = () => {
    const id = String(nextId.current++)
    setTabs((current) => [...current, { id, url: WEB_HOME, state: EMPTY }])
    setActiveId(id)
    setAddress(WEB_HOME)
    editingRef.current = false
  }

  const selectTab = (tab: BrowserTab) => {
    setActiveId(tab.id)
    setAddress(tab.state.url || tab.url)
    editingRef.current = false
  }

  const closeTab = useCallback((id: string) => {
    const current = tabsRef.current
    const index = current.findIndex((tab) => tab.id === id)
    if (index < 0) return
    refs.current[id] = null
    loadedIds.current.delete(id)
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

  useEffect(() => {
    stateRef.current = state
    tabsRef.current = tabs
    activeIdRef.current = activeId
    closeTabRef.current = closeTab
  }, [state, tabs, activeId, closeTab])

  return (
    <View
      className="flex-1 bg-white dark:bg-zinc-950"
      style={{ paddingTop: state.fullscreen ? 0 : insets.top }}
    >
      {!state.fullscreen && (
        <ServiceSelector />
      )}
      {!state.fullscreen && (
        <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
          <MaterialButton
            name="arrow-back"
            disabled={!state.canGoBack}
            onPress={() => void refs.current[activeId]?.goBack()}
            accessibilityLabel={t('web.back')}
          />
          <TextInput
            className="h-10 flex-1 rounded-full bg-zinc-100 px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
            value={address}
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
            onPress={() => void (state.loading ? refs.current[activeId]?.stop() : refs.current[activeId]?.reload())}
            accessibilityLabel={state.loading ? t('web.stop') : t('web.reload')}
          />
          <MaterialButton
            name={isBookmarked ? 'bookmark' : 'bookmark-border'}
            disabled={!/^https?:\/\//i.test(state.url)}
            onPress={toggleBookmark}
            accessibilityLabel={t(isBookmarked ? 'web.removeBookmark' : 'web.addBookmark')}
          />
          <MaterialButton
            name="play-circle-outline"
            onPress={() => setStreamsOpen(true)}
            accessibilityLabel={t('web.streamsCount', { count: detectedVideos.length })}
          />
          {detectedVideos.length > 0 ? (
            <NouText className="text-xs font-bold text-indigo-600">{detectedVideos.length}</NouText>
          ) : null}
          <MaterialButton
            name="extension"
            onPress={() => ui$.webExtensionsOpen.set(true)}
            accessibilityLabel={t('web.extensions')}
          />
          <MaterialButton name="close" onPress={closeWebBrowser} accessibilityLabel={t('web.close')} />
        </View>
      )}
      {!state.fullscreen && (
        <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
          <Pressable
            onPress={() => ui$.webHomeOpen.set(true)}
            className="h-10 w-12 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="PK Vidéocaster"
          >
            <NouText className="text-sm font-bold text-indigo-600 dark:text-indigo-300">PK</NouText>
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-1">
            {tabs.map((tab, index) => {
              const selected = tab.id === activeId
              let host = ''
              try {
                host = new URL(tab.url).hostname
              } catch {}
              const label = tab.state.title || host || t('web.newTab')
              return (
                <View
                  key={tab.id}
                  className={`m-1 max-w-48 flex-row items-center rounded-full ${
                    selected ? 'bg-indigo-100 dark:bg-indigo-950' : 'bg-zinc-100 dark:bg-zinc-900'
                  }`}
                >
                  <Pressable
                    onPress={() => selectTab(tab)}
                    className="max-w-40 px-3 py-2"
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}
                  >
                    <NouText numberOfLines={1} className="text-xs text-zinc-800 dark:text-zinc-100">
                      {index + 1}. {label}
                    </NouText>
                  </Pressable>
                  <Pressable
                    onPress={() => closeTab(tab.id)}
                    className="h-8 w-8 items-center justify-center"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.closeTab', { title: label })}
                  >
                    <MaterialIcons name="close" size={15} color={selected ? '#4f46e5' : '#71717a'} />
                  </Pressable>
                </View>
              )
            })}
          </ScrollView>
          <MaterialButton name="add" onPress={addTab} accessibilityLabel={t('web.newTab')} />
        </View>
      )}
      <Modal visible={streamsOpen} transparent animationType="slide" onRequestClose={() => setStreamsOpen(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View className="max-h-[70%] rounded-t-3xl bg-white p-4 dark:bg-zinc-900">
            <View className="flex-row items-center">
              <NouText className="flex-1 text-lg font-bold">{t('web.streamsCount', { count: detectedVideos.length })}</NouText>
              <MaterialButton name="close" onPress={() => setStreamsOpen(false)} accessibilityLabel={t('web.close')} />
            </View>
            {/* The sheet takes the height of its list, capped at 70% of the screen. */}
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
              {detectedVideos.length === 0 ? <NouText className="py-4 text-zinc-500">{t('web.noStreams')}</NouText> : null}
              {[...detectedVideos].reverse().map((video) => (
                <Pressable key={video.url} className="border-b border-zinc-200 py-3 dark:border-zinc-800" onPress={() => {
                  setStreamsOpen(false)
                  if (/^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtu\.be)\//i.test(video.url)) {
                    closeWebBrowser()
                    updateUrl(video.url)
                  } else {
                    void PKWebModule.playVideo(video.url, state.url).catch(() => showToast(t('web.playerError')))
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
                if (tab.id === activeIdRef.current && !editingRef.current) setAddress(next.url)
              }}
              onMessage={(event) => {
                const message = event.nativeEvent
                if (message.type === 'download') showToast(t('web.downloadStarted'))
                if (message.type === 'video' && message.url) {
                  const found = { url: message.url, title: message.title || t('web.videoDetected') }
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
            {tab.id === activeId && extensionsOpen ? (
              <WebExtensions
                desktop={state.desktop}
                onDesktopMode={(enabled) => void refs.current[activeId]?.setDesktopMode(enabled)}
              />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  )
}
