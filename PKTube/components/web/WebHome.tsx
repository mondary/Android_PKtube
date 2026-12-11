import { useEffect, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { useValue } from '@legendapp/state/react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { updateUrl } from '@/states/ui'
import { settings$, type FavoriteSite } from '@/states/settings'
import { clearWebStreamHistory, ensureWebHistory, removeWebStreamRecord, webHistory$ } from '@/states/web-history'
import { closeWebBrowser, isYouTubeSite, leaveWebBrowser, openWebBrowser, playWebStream, resumeWebStream } from '@/lib/web'
import { formatStreamTime, isResumable, streamAge, type WebStreamRecord } from '@/lib/web-history'
import { streamHost } from '@/lib/web-streams'
import { openServiceHome } from '@/lib/service-home'
import { isDirectMedia, loadWebLibrary } from '@/lib/web-library'
import { showToast } from '@/lib/toast'
import { NouText } from '../NouText'
import { MaterialButton } from '../button/IconButtons'
import { siteInitial } from './SiteArt'
import { t } from 'i18next'
import { readSitePreview } from '@/lib/web-site-previews'

const GAP = 12

const normalizeUrl = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) return ''
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

const open = (url: string) => {
  if (isYouTubeSite(url)) {
    closeWebBrowser()
    updateUrl(url)
    return
  }
  openWebBrowser(url)
}

/** A stream file goes straight to the Android player; a page opens in the browser. */
const openEntry = (url: string) => {
  if (isDirectMedia(url)) void playWebStream([{ url }]).catch(() => showToast(t('web.playerError')))
  else open(url)
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const Favicon = ({ site, size, radius }: { site: FavoriteSite; size: number; radius: number }) => {
  const [iconIndex, setIconIndex] = useState(0)
  let icons: string[] = []
  try {
    const url = new URL(site.url)
    icons = [
      `${url.origin}/favicon.ico`,
      `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(url.origin)}&sz=128`,
    ]
  } catch {}
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.24)',
        backgroundColor: 'rgba(0,0,0,0.28)',
      }}
      className="items-center justify-center overflow-hidden"
    >
      {icons[iconIndex] ? (
        <Image
          source={{ uri: icons[iconIndex] }}
          onError={() => setIconIndex((current) => current + 1)}
          resizeMode="contain"
          style={{ width: Math.round(size * 0.56), height: Math.round(size * 0.56) }}
        />
      ) : (
        <NouText className="font-bold text-white" style={{ fontSize: Math.round(size * 0.42) }}>
          {siteInitial(site.name)}
        </NouText>
      )}
    </View>
  )
}

const ArtworkCard = ({
  site,
  width,
  height,
  onPress,
  onLongPress,
  onRemove,
  radius = 16,
  titleSize = 13,
}: {
  site: FavoriteSite
  width: number
  height: number
  onPress: () => void
  onLongPress: () => void
  onRemove: () => void
  radius?: number
  titleSize?: number
}) => {
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void readSitePreview(site.url).then((image) => { if (active) setPreview(image) }).catch(() => {})
    return () => { active = false }
  }, [site.url])
  return (
  <Pressable
    onPress={onPress}
    onLongPress={onLongPress}
    delayLongPress={350}
    android_ripple={{ color: 'rgba(255,255,255,0.14)' }}
    accessibilityRole="button"
    accessibilityLabel={site.name}
    style={{ width, height, flexShrink: 0, borderRadius: radius, overflow: 'hidden' }}
  >
    {preview
      ? <Image source={{ uri: preview }} resizeMode="cover" style={{ position: 'absolute', width: '100%', height: '100%' }} />
      : <View className="flex-1 items-center justify-center bg-zinc-800 px-3">
          <MaterialIcons name="web" size={26} color="#a1a1aa" />
          <NouText className="mt-1 text-center text-[10px] text-zinc-400">{t('web.previewAfterVisit', 'Preview after opening')}</NouText>
        </View>}
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 55, backgroundColor: 'rgba(0,0,0,0.65)' }} />
    <View className="absolute left-2 top-2">
      <Favicon site={site} size={24} radius={8} />
    </View>
    <Pressable
      onPress={onRemove}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={t('web.removeSite')}
      className="absolute right-1.5 top-1.5 h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-black/35 active:bg-black/70"
    >
      <MaterialIcons name="close" size={13} color="white" />
    </Pressable>
    <View className="absolute inset-x-0 bottom-0 px-2.5 pb-2.5">
      <NouText className="font-semibold leading-4 text-white" style={{ fontSize: titleSize }} numberOfLines={2}>
        {site.name}
      </NouText>
      <NouText className="mt-1 text-[9px] uppercase tracking-[0.1em] text-white/50" numberOfLines={1}>
        {hostOf(site.url)}
      </NouText>
    </View>
  </Pressable>
  )
}

const SectionTitle = ({
  title,
  count,
  action,
}: {
  title: string
  count?: number
  action?: React.ReactNode
}) => (
    <View className="mb-3 mt-7 flex-row items-center gap-2 px-4">
    <NouText className="text-[17px] font-bold tracking-tight text-white">{title}</NouText>
    {count ? (
      <View className="rounded-full bg-white/10 px-2 py-0.5">
        <NouText className="text-[10px] font-bold text-white/60">{count}</NouText>
      </View>
    ) : null}
    <View className="flex-1" />
    {action}
  </View>
)

/** The page's screenshot when there is one, for a stream watched there. */
const StreamArtwork = ({ url, width, height, radius }: { url: string; width: number; height: number; radius: number }) => {
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void readSitePreview(url).then((image) => { if (active) setPreview(image) }).catch(() => {})
    return () => { active = false }
  }, [url])
  return (
    <View
      style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' }}
      className="items-center justify-center"
    >
      {preview
        ? <Image source={{ uri: preview }} resizeMode="cover" style={{ position: 'absolute', width: '100%', height: '100%' }} />
        : <MaterialIcons name="movie" size={22} color="#a1a1aa" />}
    </View>
  )
}

const streamTitle = (record: WebStreamRecord) => record.pageTitle || streamHost(record.pageUrl) || record.pageUrl

/** "5 min ago", in the coarse unit a list line has room for. */
const streamAgeLabel = (timestamp: number) => {
  const age = streamAge(timestamp)
  if (age.unit === 'now') return t('web.historyNow')
  if (age.unit === 'minute') return t('web.historyMinutesAgo', { count: age.count })
  if (age.unit === 'hour') return t('web.historyHoursAgo', { count: age.count })
  return t('web.historyDaysAgo', { count: age.count })
}

type Sheet = 'closed' | 'site' | 'library'
type Action = { label: string; onPress: () => void; destructive?: boolean }

export const WebHome = () => {
  const insets = useSafeAreaInsets()
  const { width: windowWidth } = useWindowDimensions()
  const isDark = true
  const favorites = useValue(settings$.favoriteSites)
  const bookmarks = useValue(settings$.webBookmarks)
  const library = useValue(settings$.webLibrary)
  const librarySource = useValue(settings$.webLibrarySource)
  const socials = useValue(settings$.webServices)
  const history = useValue(webHistory$.records)
  // The film that was left unfinished comes first; the others follow as a short list.
  const toResume = history.find(isResumable)
  const recent = history.filter((record) => record.key !== toResume?.key).slice(0, 5)
  const [sheet, setSheet] = useState<Sheet>('closed')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [actions, setActions] = useState<{ title: string; items: Action[] } | null>(null)
  // The modal window is not resized by the keyboard: lift the sheet ourselves.
  const [keyboard, setKeyboard] = useState(0)
  const [enter] = useState(() => new Animated.Value(0))
  const gridWidth = Math.floor((windowWidth - 32 - GAP * 2) / 3)
  const gridHeight = Math.round(gridWidth * 1.44)
  const linkWidth = Math.floor((windowWidth - 32 - GAP) / 2)
  const linkHeight = Math.round(linkWidth * 0.68)
  // The tiles read alphabetically, same-named sites by their address.
  const sortedFavorites = [...favorites].sort(
    (a, b) => a.name.localeCompare(b.name) || a.url.localeCompare(b.url),
  )

  useEffect(() => {
    void ensureWebHistory()
  }, [])

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (event) => setKeyboard(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (cancelled) return
        if (reduce) {
          enter.setValue(1)
          return
        }
        Animated.timing(enter, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start()
      })
      .catch(() => enter.setValue(1))
    return () => {
      cancelled = true
    }
  }, [enter])

  const addSite = () => {
    const cleanUrl = normalizeUrl(url)
    const cleanName = name.trim() || cleanUrl.replace(/^https?:\/\//i, '')
    if (!cleanUrl || !cleanName) return
    settings$.favoriteSites.set([...favorites, { name: cleanName, url: cleanUrl }])
    setName('')
    setUrl('')
    setSheet('closed')
    showToast(t('web.siteAdded'))
  }

  const importLibrary = async () => {
    if (!source.trim() || busy) return
    setBusy(true)
    setNotice('')
    try {
      const result = await loadWebLibrary(source)
      settings$.webLibrary.set(result.entries)
      settings$.webLibrarySource.set(result.source)
      setNotice(t('web.libraryImported', { count: result.entries.length }))
      setSource('')
      setSheet('closed')
      showToast(t('web.libraryImported', { count: result.entries.length }))
    } catch {
      setNotice(t('web.libraryError'))
    } finally {
      setBusy(false)
    }
  }

  const refreshLibrary = async () => {
    if (!librarySource || busy) return
    setBusy(true)
    try {
      const result = await loadWebLibrary(librarySource)
      settings$.webLibrary.set(result.entries)
      showToast(t('web.libraryImported', { count: result.entries.length }))
    } catch {
      showToast(t('web.libraryError'))
    } finally {
      setBusy(false)
    }
  }

  const addToFavorites = (site: FavoriteSite) => {
    if (favorites.some((entry) => entry.url === site.url)) return
    settings$.favoriteSites.set([...favorites, site])
    showToast(t('web.siteAdded'))
  }

  const siteActions = (site: FavoriteSite, from: 'favorite' | 'bookmark' | 'library') => {
    const items: Action[] = [{ label: t('web.open'), onPress: () => openEntry(site.url) }]
    if (from !== 'favorite' && !favorites.some((entry) => entry.url === site.url)) {
      items.push({ label: t('web.makeFavorite'), onPress: () => addToFavorites(site) })
    }
    if (from === 'bookmark') {
      items.push({
        label: t('web.bookmarkRemoved'),
        destructive: true,
        onPress: () => settings$.webBookmarks.set(bookmarks.filter((entry) => entry.url !== site.url)),
      })
    }
    if (from === 'favorite') {
      items.push({
        label: t('web.removeSite'),
        destructive: true,
        onPress: () => settings$.favoriteSites.set(favorites.filter((entry) => entry.url !== site.url)),
      })
    }
    setActions({ title: site.name, items })
  }

  const field = 'h-11 rounded-xl bg-zinc-100 px-3 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
  const addSiteSheet = () => {
    setNotice('')
    setSheet('site')
  }

  // Swiping the title bar is a second way to switch services besides the
  // floating button. The page never sees the gesture, so a Facebook-style
  // swipe cannot create a story: this bar belongs to the app alone.
  const swipeTargets = useRef<{ left: () => void; right: () => void }>({ left: () => {}, right: () => {} })
  useEffect(() => {
    const cycle = ['YouTube', 'Music', 'home', ...socials]
    const index = cycle.indexOf('home')
    const goto = (service: string) => {
      if (service === 'YouTube') {
        leaveWebBrowser()
        openServiceHome('https://m.youtube.com/')
      } else if (service === 'Music') {
        leaveWebBrowser()
        openServiceHome('https://music.youtube.com/')
      } else if (service === 'x') {
        openWebBrowser('https://x.com/', 'https://x.com/')
      } else if (service === 'instagram') {
        openWebBrowser('https://www.instagram.com/', 'https://www.instagram.com/')
      } else if (service === 'facebook') {
        openWebBrowser('https://www.facebook.com/', 'https://www.facebook.com/')
      }
    }
    swipeTargets.current = {
      left: () => goto(cycle[(index + 1) % cycle.length]),
      right: () => goto(cycle[(index - 1 + cycle.length) % cycle.length]),
    }
  }, [socials])
  const titleSwipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_event, gesture) => {
        const targets = swipeTargets.current
        if (gesture.dx < 0) targets.left()
        else targets.right()
      },
    }),
  ).current

  return (
    <View className="flex-1 bg-[#08080a]">
      <View className="flex-row items-center gap-3 px-4 pb-2 pt-3" {...titleSwipe.panHandlers}>
        <View className="h-9 w-9 items-center justify-center rounded-xl bg-white">
          <MaterialIcons name="play-arrow" size={22} color={isDark ? '#09090b' : '#ffffff'} />
        </View>
        <View className="flex-1">
          <NouText className="text-[9px] font-semibold uppercase tracking-[0.3em] text-white/40">
            PK
          </NouText>
          <NouText className="mt-0.5 text-[19px] font-bold tracking-tight text-white">
            Vidéocaster
          </NouText>
        </View>
        <Pressable
          onPress={addSiteSheet}
          className="h-10 w-10 items-center justify-center rounded-full bg-white active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel={t('web.addSite')}
        >
          <MaterialIcons name="add" size={22} color={isDark ? '#09090b' : '#ffffff'} />
        </Pressable>
      </View>

      <Animated.View
        className="flex-1"
        style={{
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        }}
      >
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
          {toResume && (
            <>
              <SectionTitle title={t('web.resumeTitle')} />
              <View className="mx-4 overflow-hidden rounded-2xl bg-white/[0.06]" style={{ elevation: 6 }}>
                <Pressable
                  onPress={() => resumeWebStream(toResume)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('web.resumeAction', { time: formatStreamTime(toResume.positionMs) })} — ${streamTitle(toResume)}`}
                  className="flex-row items-center gap-3 p-3 active:bg-white/[0.04]"
                >
                  <View className="h-16 w-[108px] flex-shrink-0">
                    <StreamArtwork url={toResume.pageUrl} width={108} height={64} radius={12} />
                    <View
                      pointerEvents="none"
                      className="absolute inset-0 items-center justify-center"
                    >
                      <View className="h-9 w-9 items-center justify-center rounded-full bg-black/60">
                        <MaterialIcons name="play-arrow" size={24} color="#c7d2fe" />
                      </View>
                    </View>
                  </View>
                  <View className="flex-1">
                    <NouText numberOfLines={2} className="text-sm font-semibold leading-[18px] text-white">
                      {streamTitle(toResume)}
                    </NouText>
                    <NouText numberOfLines={1} className="mt-1 text-[11px] text-white/50">
                      {t('web.resumeAction', { time: formatStreamTime(toResume.positionMs) })}
                    </NouText>
                    <NouText numberOfLines={1} className="mt-0.5 text-[11px] text-white/35">
                      {t('web.resumeOf', { time: formatStreamTime(toResume.durationMs) })} · {toResume.streamLabel}
                    </NouText>
                  </View>
                </Pressable>
                <View className="mx-3 mb-3 h-1 overflow-hidden rounded-full bg-white/10">
                  <View
                    className="h-full rounded-full bg-indigo-400"
                    style={{ width: `${Math.min(100, Math.max(2, (toResume.positionMs / toResume.durationMs) * 100))}%` }}
                  />
                </View>
              </View>
            </>
          )}

          {recent.length > 0 && (
            <>
              <SectionTitle
                title={t('web.recentStreams')}
                count={history.length}
                action={
                  <Pressable
                    onPress={() => {
                      Alert.alert(t('web.historyClear'), t('web.historyClearConfirm'), [
                        { text: t('buttons.cancel'), style: 'cancel' },
                        { text: t('web.historyClear'), style: 'destructive', onPress: () => void clearWebStreamHistory() },
                      ])
                    }}
                    hitSlop={8}
                    className="h-8 items-center justify-center rounded-full bg-white/10 px-3 active:bg-white/20"
                    accessibilityRole="button"
                    accessibilityLabel={t('web.historyClear')}
                  >
                    <NouText className="text-xs font-semibold text-white/70">{t('web.historyClear')}</NouText>
                  </Pressable>
                }
              />
              <View className="mx-4 overflow-hidden rounded-2xl bg-white/[0.06]">
                {recent.map((record, index) => (
                  <View key={record.key} style={index > 0 ? { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' } : undefined}>
                    <Pressable
                      onPress={() => resumeWebStream(record)}
                      className="flex-row items-center gap-3 py-2.5 pl-3 pr-1.5 active:bg-white/[0.04]"
                      accessibilityRole="button"
                      accessibilityLabel={`${streamTitle(record)} — ${isResumable(record) ? t('web.resumeAction', { time: formatStreamTime(record.positionMs) }) : t('web.play')}`}
                    >
                      <MaterialIcons
                        name={isResumable(record) ? 'play-circle-outline' : 'replay'}
                        size={22}
                        color="#a5b4fc"
                      />
                      <View className="flex-1">
                        <NouText numberOfLines={1} className="text-[13px] font-semibold text-white">{streamTitle(record)}</NouText>
                        <NouText numberOfLines={1} className="text-[11px] text-white/45">
                          {isResumable(record)
                            ? t('web.resumeAt', { time: formatStreamTime(record.positionMs) })
                            : record.streamLabel} · {streamAgeLabel(record.updatedAt)}
                        </NouText>
                      </View>
                      <Pressable
                        onPress={() => void removeWebStreamRecord(record.key)}
                        hitSlop={6}
                        className="h-9 w-9 items-center justify-center rounded-full active:bg-white/10"
                        accessibilityRole="button"
                        accessibilityLabel={t('web.historyRemove')}
                      >
                        <MaterialIcons name="close" size={16} color="rgba(255,255,255,0.55)" />
                      </Pressable>
                    </Pressable>
                  </View>
                ))}
              </View>
            </>
          )}

          {favorites.length === 0 ? (
            <Pressable
              onPress={addSiteSheet}
              accessibilityRole="button"
              accessibilityLabel={t('web.addSite')}
              className="mx-4 mt-4 flex-row items-center gap-3 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] px-4 py-4 active:bg-white/[0.06]"
            >
              <View className="h-10 w-10 items-center justify-center rounded-full bg-white">
                <MaterialIcons name="add" size={22} color={isDark ? '#09090b' : '#ffffff'} />
              </View>
              <NouText className="flex-1 text-sm leading-5 text-white/60">
                {t('web.noFavorites')}
              </NouText>
            </Pressable>
          ) : (
            <>
              <SectionTitle title={t('web.favorites')} count={favorites.length} />
              <View className="flex-row flex-wrap px-4" style={{ gap: GAP }}>
                {sortedFavorites.map((site) => (
                  <ArtworkCard
                    key={`favorite-${site.url}`}
                    site={site}
                    width={linkWidth}
                    height={linkHeight}
                    titleSize={14}
                    onPress={() => openEntry(site.url)}
                    onLongPress={() => siteActions(site, 'favorite')}
                    onRemove={() => settings$.favoriteSites.set(favorites.filter((entry) => entry.url !== site.url))}
                  />
                ))}
              </View>
            </>
          )}

          {library.length > 0 ? (
            <>
              <SectionTitle
                title={t('web.library')}
                count={library.length}
                action={
                  <Pressable
                    onPress={() => void refreshLibrary()}
                    disabled={!librarySource || busy}
                    hitSlop={8}
                    className="h-8 w-8 items-center justify-center rounded-full bg-white/10 active:bg-white/20 disabled:opacity-30"
                    accessibilityLabel={t('web.libraryRefresh')}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={isDark ? '#ffffff' : '#18181b'} />
                    ) : (
                      <MaterialIcons name="refresh" size={17} color={isDark ? '#e4e4e7' : '#3f3f46'} />
                    )}
                  </Pressable>
                }
              />
              <View className="flex-row flex-wrap px-4" style={{ gap: GAP }}>
                {library.map((site) => (
                  <ArtworkCard
                    key={`library-${site.url}`}
                    site={site}
                    width={gridWidth}
                    height={gridHeight}
                    onPress={() => openEntry(site.url)}
                    onLongPress={() => siteActions(site, 'library')}
                    onRemove={() => settings$.webLibrary.set(library.filter((entry) => entry.url !== site.url))}
                  />
                ))}
              </View>
            </>
          ) : null}

          <SectionTitle title={t('web.bookmarks')} count={bookmarks.length} />
          {bookmarks.length > 0 ? (
            <View className="flex-row flex-wrap px-4" style={{ gap: GAP }}>
              {bookmarks.map((site) => (
                <ArtworkCard
                  key={`bookmark-${site.url}`}
                  site={site}
                  width={linkWidth}
                  height={linkHeight}
                  titleSize={14}
                  onPress={() => openEntry(site.url)}
                  onLongPress={() => siteActions(site, 'bookmark')}
                  onRemove={() => settings$.webBookmarks.set(bookmarks.filter((entry) => entry.url !== site.url))}
                />
              ))}
            </View>
          ) : (
            <NouText className="px-4 text-sm text-white/40">{t('web.noBookmarks')}</NouText>
          )}

          {favorites.length > 0 ? (
            <NouText className="mx-6 mt-8 text-center text-[11px] leading-4 text-white/25">
              {t('web.longPressHint')}
            </NouText>
          ) : null}
        </ScrollView>
      </Animated.View>

      <Modal visible={sheet !== 'closed'} transparent animationType="slide" onRequestClose={() => setSheet('closed')}>
        <View className="flex-1 justify-end bg-black/50" style={{ paddingBottom: keyboard || insets.bottom }}>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ maxHeight: '100%' }}
            keyboardShouldPersistTaps="handled"
          >
          <View className="rounded-t-3xl bg-white p-4 dark:bg-zinc-900">
            <View className="flex-row items-center">
              <NouText className="flex-1 text-lg font-bold">
                {sheet === 'library' ? t('web.importLibrary') : t('web.addSite')}
              </NouText>
              <MaterialButton name="close" onPress={() => setSheet('closed')} accessibilityLabel={t('web.close')} />
            </View>
            {sheet === 'library' ? (
              <>
                <TextInput
                  className={`${field} mt-2 h-24 text-start`}
                  style={{ textAlignVertical: 'top' }}
                  value={source}
                  onChangeText={setSource}
                  placeholder={t('web.libraryPlaceholder')}
                  placeholderTextColor="#71717a"
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline
                  accessibilityLabel={t('web.libraryPlaceholder')}
                />
                <NouText className="px-1 pb-2 pt-1 text-xs text-zinc-500">{t('web.libraryHint')}</NouText>
                {notice ? <NouText className="px-1 pb-2 text-sm text-red-600 dark:text-red-400">{notice}</NouText> : null}
                <Pressable
                  onPress={() => void importLibrary()}
                  disabled={busy || !source.trim()}
                  className="h-11 flex-row items-center justify-center gap-2 rounded-xl bg-indigo-600 active:opacity-70 disabled:opacity-40"
                  accessibilityRole="button"
                >
                  {busy ? <ActivityIndicator size="small" color="white" /> : null}
                  <NouText className="text-sm font-semibold text-white">{t('web.import')}</NouText>
                </Pressable>
                <Pressable
                  onPress={addSiteSheet}
                  className="mt-2 items-center rounded-xl bg-zinc-100 py-2 dark:bg-zinc-800"
                >
                  <NouText className="text-sm">{t('web.addSite')}</NouText>
                </Pressable>
              </>
            ) : (
              <>
                <TextInput
                  className={`${field} mt-2`}
                  value={name}
                  onChangeText={setName}
                  placeholder={t('web.siteName')}
                  placeholderTextColor="#71717a"
                  accessibilityLabel={t('web.siteName')}
                />
                <TextInput
                  className={`${field} mt-2`}
                  value={url}
                  onChangeText={setUrl}
                  placeholder={t('web.siteUrl')}
                  placeholderTextColor="#71717a"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  accessibilityLabel={t('web.siteUrl')}
                />
                <Pressable
                  onPress={addSite}
                  disabled={!url.trim()}
                  className="mt-3 h-11 items-center justify-center rounded-xl bg-zinc-900 active:opacity-70 disabled:opacity-40 dark:bg-zinc-100"
                  accessibilityRole="button"
                >
                  <NouText className="text-sm font-semibold text-white dark:text-zinc-900">{t('web.add')}</NouText>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setNotice('')
                    setSheet('library')
                  }}
                  className="mt-2 items-center rounded-xl bg-indigo-100 py-2 dark:bg-indigo-950"
                >
                  <NouText className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                    {t('web.importLibrary')}
                  </NouText>
                </Pressable>
              </>
            )}
          </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={actions !== null} transparent animationType="fade" onRequestClose={() => setActions(null)}>
        <Pressable className="flex-1 justify-end bg-black/50" onPress={() => setActions(null)}>
          <View className="rounded-t-3xl bg-white p-4 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 24 }}>
            <NouText className="px-1 pb-2 text-lg font-bold" numberOfLines={1}>
              {actions?.title}
            </NouText>
            {actions?.items.map((item) => (
              <Pressable
                key={item.label}
                onPress={() => {
                  setActions(null)
                  item.onPress()
                }}
                className="rounded-xl px-2 py-3 active:bg-zinc-100 dark:active:bg-zinc-800"
                accessibilityRole="button"
              >
                <NouText className={item.destructive ? 'text-red-600 dark:text-red-400' : ''}>{item.label}</NouText>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}
