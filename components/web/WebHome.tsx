import { useEffect, useState } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native'
import { useValue } from '@legendapp/state/react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { updateUrl } from '@/states/ui'
import { settings$, type FavoriteSite } from '@/states/settings'
import { closeWebBrowser, isYouTubeSite, openWebBrowser, playWebStream } from '@/lib/web'
import { isDirectMedia, loadWebLibrary } from '@/lib/web-library'
import { showToast } from '@/lib/toast'
import { NouText } from '../NouText'
import { MaterialButton } from '../button/IconButtons'
import { SiteArt, siteInitial } from './SiteArt'
import { t } from 'i18next'

const HERO_HEIGHT = 214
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
  const [failed, setFailed] = useState(false)
  let icon = ''
  try {
    icon = `${new URL(site.url).origin}/favicon.ico`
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
      {icon && !failed ? (
        <Image
          source={{ uri: icon }}
          onError={() => setFailed(true)}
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

const HeroCard = ({
  site,
  width,
  onPress,
  onDetails,
}: {
  site: FavoriteSite
  width: number
  onPress: () => void
  onDetails: () => void
}) => (
  <Pressable
    onPress={onPress}
    onLongPress={onDetails}
    delayLongPress={350}
    android_ripple={{ color: 'rgba(255,255,255,0.14)' }}
    accessibilityRole="button"
    accessibilityLabel={site.name}
    style={{ width, height: HERO_HEIGHT, flexShrink: 0, borderRadius: 24, overflow: 'hidden' }}
  >
    <SiteArt seed={site.url} title={site.name} />
    <View className="flex-1 justify-between p-4">
      <View className="flex-row items-start">
        <Favicon site={site} size={38} radius={12} />
        <View className="flex-1" />
        <Pressable
          onPress={onDetails}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('web.details')}
          className="h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/30 active:bg-black/60"
        >
          <MaterialIcons name="more-horiz" size={18} color="white" />
        </Pressable>
      </View>
      <View>
        <NouText className="text-[25px] font-extrabold leading-7 tracking-tight text-white" numberOfLines={2}>
          {site.name}
        </NouText>
        <NouText className="mt-1 text-[10px] uppercase tracking-[0.16em] text-white/55" numberOfLines={1}>
          {hostOf(site.url)}
        </NouText>
        <View className="mt-3 flex-row items-center gap-2">
          <View className="flex-row items-center gap-1 rounded-full bg-white px-3.5 py-1.5">
            <MaterialIcons name="play-arrow" size={18} color="#09090b" />
            <NouText className="text-[13px] font-bold text-black dark:text-black">{t('web.open')}</NouText>
          </View>
          <Pressable
            onPress={onDetails}
            accessibilityRole="button"
            accessibilityLabel={t('web.details')}
            className="flex-row items-center gap-1 rounded-full border border-white/25 bg-black/25 px-3.5 py-1.5 active:bg-black/50"
          >
            <MaterialIcons name="info-outline" size={14} color="white" />
            <NouText className="text-[13px] font-semibold text-white">{t('web.details')}</NouText>
          </Pressable>
        </View>
      </View>
    </View>
  </Pressable>
)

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
}) => (
  <Pressable
    onPress={onPress}
    onLongPress={onLongPress}
    delayLongPress={350}
    android_ripple={{ color: 'rgba(255,255,255,0.14)' }}
    accessibilityRole="button"
    accessibilityLabel={site.name}
    style={{ width, height, flexShrink: 0, borderRadius: radius, overflow: 'hidden' }}
  >
    <SiteArt seed={site.url} title={site.name} />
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
    <NouText className="text-[17px] font-bold tracking-tight text-zinc-900 dark:text-white">{title}</NouText>
    {count ? (
      <View className="rounded-full bg-black/[0.06] px-2 py-0.5 dark:bg-white/10">
        <NouText className="text-[10px] font-bold text-zinc-500 dark:text-white/60">{count}</NouText>
      </View>
    ) : null}
    <View className="flex-1" />
    {action}
  </View>
)

type Sheet = 'closed' | 'site' | 'library'
type Action = { label: string; onPress: () => void; destructive?: boolean }

export const WebHome = () => {
  const insets = useSafeAreaInsets()
  const { width: windowWidth } = useWindowDimensions()
  const isDark = useColorScheme() !== 'light'
  const favorites = useValue(settings$.favoriteSites)
  const bookmarks = useValue(settings$.webBookmarks)
  const library = useValue(settings$.webLibrary)
  const librarySource = useValue(settings$.webLibrarySource)
  const [sheet, setSheet] = useState<Sheet>('closed')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [actions, setActions] = useState<{ title: string; items: Action[] } | null>(null)
  const [heroIndex, setHeroIndex] = useState(0)
  // The modal window is not resized by the keyboard: lift the sheet ourselves.
  const [keyboard, setKeyboard] = useState(0)
  const [enter] = useState(() => new Animated.Value(0))
  const heroWidth = Math.max(260, windowWidth - 32)
  const gridWidth = Math.floor((windowWidth - 32 - GAP * 2) / 3)
  const gridHeight = Math.round(gridWidth * 1.44)
  const linkWidth = Math.floor((windowWidth - 32 - GAP) / 2)
  const linkHeight = Math.round(linkWidth * 0.58)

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

  return (
    <View className="flex-1 bg-[#f5f2ec] dark:bg-[#08080a]">
      <View className="flex-row items-center gap-3 px-4 pb-2 pt-3">
        <View className="h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 dark:bg-white">
          <MaterialIcons name="play-arrow" size={22} color={isDark ? '#09090b' : '#ffffff'} />
        </View>
        <View className="flex-1">
          <NouText className="text-[9px] font-semibold uppercase tracking-[0.3em] text-zinc-400 dark:text-white/40">
            PK
          </NouText>
          <NouText className="mt-0.5 text-[19px] font-bold tracking-tight text-zinc-900 dark:text-white">
            Vidéocaster
          </NouText>
        </View>
        <Pressable
          onPress={addSiteSheet}
          className="h-10 w-10 items-center justify-center rounded-full bg-zinc-900 active:opacity-70 dark:bg-white"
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
          {favorites.length > 0 ? (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                style={{ height: HERO_HEIGHT, flexGrow: 0, flexShrink: 0 }}
                snapToInterval={heroWidth + GAP}
                snapToAlignment="start"
                contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, width: favorites.length * (heroWidth + GAP) + 32 }}
                onMomentumScrollEnd={(event) => {
                  const index = Math.round(event.nativeEvent.contentOffset.x / (heroWidth + GAP))
                  setHeroIndex(Math.max(0, Math.min(favorites.length - 1, index)))
                }}
              >
                {favorites.map((site) => (
                  <HeroCard
                    key={`hero-${site.url}`}
                    site={site}
                    width={heroWidth}
                    onPress={() => openEntry(site.url)}
                    onDetails={() => siteActions(site, 'favorite')}
                  />
                ))}
              </ScrollView>
              {favorites.length > 1 ? (
                <View className="mt-3 flex-row items-center justify-center gap-1.5">
                  {favorites.map((site, index) => (
                    <View
                      key={`dot-${site.url}`}
                      style={{
                        height: 5,
                        width: index === heroIndex ? 18 : 5,
                        borderRadius: 3,
                        backgroundColor: index === heroIndex
                          ? isDark ? '#ffffff' : '#18181b'
                          : isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)',
                      }}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <Pressable
              onPress={addSiteSheet}
              accessibilityRole="button"
              accessibilityLabel={t('web.emptyHeroTitle')}
              style={{ width: heroWidth, height: HERO_HEIGHT, borderRadius: 24, marginHorizontal: 16, marginTop: 6 }}
              className="items-center justify-center border border-dashed border-black/15 bg-black/[0.02] active:bg-black/[0.04] dark:border-white/20 dark:bg-white/[0.03] dark:active:bg-white/[0.06]"
            >
              <View className="h-12 w-12 items-center justify-center rounded-full bg-zinc-900 dark:bg-white">
                <MaterialIcons name="add" size={26} color={isDark ? '#09090b' : '#ffffff'} />
              </View>
              <NouText className="mt-4 text-[17px] font-bold text-zinc-900 dark:text-white">
                {t('web.emptyHeroTitle')}
              </NouText>
              <NouText className="mt-1 px-10 text-center text-sm leading-5 text-zinc-500 dark:text-white/50">
                {t('web.emptyHeroHint')}
              </NouText>
            </Pressable>
          )}

          {favorites.length > 0 ? (
            <>
              <SectionTitle title={t('web.favorites')} count={favorites.length} />
              <View className="flex-row flex-wrap px-4" style={{ gap: GAP }}>
                {favorites.map((site) => (
                  <ArtworkCard
                    key={`favorite-${site.url}`}
                    site={site}
                    width={gridWidth}
                    height={gridHeight}
                    onPress={() => openEntry(site.url)}
                    onLongPress={() => siteActions(site, 'favorite')}
                    onRemove={() => settings$.favoriteSites.set(favorites.filter((entry) => entry.url !== site.url))}
                  />
                ))}
              </View>
            </>
          ) : null}

          {library.length === 0 ? (
            <>
              <SectionTitle title={t('web.library')} />
              <Pressable
                onPress={() => setSheet('library')}
                accessibilityRole="button"
                accessibilityLabel={t('web.importLibrary')}
                className="mx-4 flex-row items-center gap-3 rounded-2xl border border-dashed border-black/15 bg-black/[0.02] px-4 py-4 active:bg-black/[0.04] dark:border-white/20 dark:bg-white/[0.03] dark:active:bg-white/[0.06]"
              >
                <View className="h-10 w-10 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/10">
                  <MaterialIcons name="playlist-add" size={21} color={isDark ? '#e4e4e7' : '#3f3f46'} />
                </View>
                <View className="flex-1">
                  <NouText className="text-sm font-semibold text-zinc-900 dark:text-white">
                    {t('web.importLibrary')}
                  </NouText>
                  <NouText className="mt-0.5 text-xs leading-4 text-zinc-500 dark:text-white/40" numberOfLines={2}>
                    {t('web.libraryEmptyHint')}
                  </NouText>
                </View>
                <MaterialIcons name="chevron-right" size={20} color={isDark ? '#71717a' : '#a1a1aa'} />
              </Pressable>
            </>
          ) : (
            <>
              <SectionTitle
                title={t('web.library')}
                count={library.length}
                action={
                  <Pressable
                    onPress={() => void refreshLibrary()}
                    disabled={!librarySource || busy}
                    hitSlop={8}
                    className="h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] active:bg-black/10 disabled:opacity-30 dark:bg-white/10 dark:active:bg-white/20"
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
          )}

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
            <NouText className="px-4 text-sm text-zinc-500 dark:text-white/40">{t('web.noBookmarks')}</NouText>
          )}

          {favorites.length > 0 ? (
            <NouText className="mx-6 mt-8 text-center text-[11px] leading-4 text-zinc-400 dark:text-white/25">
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
