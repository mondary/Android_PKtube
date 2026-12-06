import { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Keyboard, Modal, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import PKWebModule from '@/modules/pk-web'
import { updateUrl } from '@/states/ui'
import { settings$, type FavoriteSite } from '@/states/settings'
import { closeWebBrowser, isYouTubeSite, openWebBrowser } from '@/lib/web'
import { isDirectMedia, loadWebLibrary } from '@/lib/web-library'
import { showToast } from '@/lib/toast'
import { NouText } from '../NouText'
import { MaterialButton } from '../button/IconButtons'
import { t } from 'i18next'

const colors = ['#ef4444', '#8b5cf6', '#06b6d4', '#f59e0b', '#22c55e', '#ec4899']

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
  if (isDirectMedia(url)) void PKWebModule.playVideo(url, '').catch(() => showToast(t('web.playerError')))
  else open(url)
}

const SiteCard = ({
  site,
  index,
  onRemove,
  onPress,
  onLongPress,
  badge,
}: {
  site: FavoriteSite
  index: number
  onRemove: () => void
  onPress: () => void
  onLongPress?: () => void
  badge?: string
}) => {
  const [iconFailed, setIconFailed] = useState(false)
  let icon = ''
  try {
    icon = `${new URL(site.url).origin}/favicon.ico`
  } catch {}
  const color = colors[index % colors.length]
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={{ width: '47%' }}
      className="m-1 items-center gap-2 rounded-2xl border border-zinc-200 bg-white px-3 py-4 active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:active:bg-zinc-800"
    >
      <View className="h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: color + '22' }}>
        {icon && !iconFailed ? (
          <Image source={{ uri: icon }} onError={() => setIconFailed(true)} style={{ width: 28, height: 28 }} />
        ) : (
          <NouText className="text-lg font-bold" style={{ color }}>
            {site.name.slice(0, 1).toUpperCase()}
          </NouText>
        )}
      </View>
      <NouText className="text-sm font-medium" numberOfLines={1}>
        {site.name}
      </NouText>
      {badge ? <NouText className="text-[10px] text-zinc-500">{badge}</NouText> : null}
      <Pressable
        onPress={onRemove}
        hitSlop={8}
        className="absolute right-1 top-1 h-7 w-7 items-center justify-center rounded-full active:bg-zinc-200 dark:active:bg-zinc-800"
        accessibilityLabel={t('web.removeSite')}
      >
        <MaterialIcons name="close" size={15} color="#71717a" />
      </Pressable>
    </Pressable>
  )
}

const Heading = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <View className="mx-4 mt-6 flex-row items-center">
    <NouText className="flex-1 text-[11px] uppercase tracking-[0.18em] text-zinc-500">{children}</NouText>
    {action}
  </View>
)

type Sheet = 'closed' | 'site' | 'library'
type Action = { label: string; onPress: () => void; destructive?: boolean }

export const WebHome = () => {
  const insets = useSafeAreaInsets()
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
  // The modal window is not resized by the keyboard: lift the sheet ourselves.
  const [keyboard, setKeyboard] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (event) => setKeyboard(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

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

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <View className="flex-row items-center gap-2 px-4 pb-1 pt-3">
        <NouText className="flex-1 text-xl font-semibold">PK Vidéocaster</NouText>
        <Pressable
          onPress={() => {
            setNotice('')
            setSheet('site')
          }}
          className="h-10 w-10 items-center justify-center rounded-full bg-indigo-600 active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel={t('web.addSite')}
        >
          <MaterialIcons name="add" size={24} color="white" />
        </Pressable>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120 }}>
        <Heading>{t('web.favorites')}</Heading>
        <View className="flex-row flex-wrap px-3 pt-2">
          {favorites.map((site, index) => (
            <SiteCard
              key={`${site.name}-${site.url}`}
              site={site}
              index={index}
              onPress={() => openEntry(site.url)}
              onLongPress={() => siteActions(site, 'favorite')}
              onRemove={() => settings$.favoriteSites.set(favorites.filter((entry) => entry.url !== site.url))}
            />
          ))}
        </View>
        {favorites.length === 0 ? (
          <NouText className="mx-4 mt-2 text-sm text-zinc-500">{t('web.noFavorites')}</NouText>
        ) : null}

        {library.length > 0 ? (
          <>
            <Heading
              action={
                <Pressable
                  onPress={() => void refreshLibrary()}
                  disabled={!librarySource || busy}
                  hitSlop={8}
                  className="h-8 w-8 items-center justify-center rounded-full active:bg-zinc-200 disabled:opacity-30 dark:active:bg-zinc-800"
                  accessibilityLabel={t('web.libraryRefresh')}
                >
                  {busy ? <ActivityIndicator size="small" /> : <MaterialIcons name="refresh" size={18} color="#71717a" />}
                </Pressable>
              }
            >
              {t('web.library')} · {library.length}
            </Heading>
            <View className="flex-row flex-wrap px-3 pt-2">
              {library.map((site, index) => (
                <SiteCard
                  key={`library-${site.url}`}
                  site={site}
                  index={index + favorites.length}
                  onPress={() => openEntry(site.url)}
                  onLongPress={() => siteActions(site, 'library')}
                  onRemove={() => settings$.webLibrary.set(library.filter((entry) => entry.url !== site.url))}
                />
              ))}
            </View>
          </>
        ) : null}

        <Heading>{t('web.bookmarks')}</Heading>
        <View className="flex-row flex-wrap px-3 pt-2">
          {bookmarks.map((site, index) => (
            <SiteCard
              key={`bookmark-${site.url}`}
              site={site}
              index={index + favorites.length}
              onPress={() => openEntry(site.url)}
              onLongPress={() => siteActions(site, 'bookmark')}
              onRemove={() => settings$.webBookmarks.set(bookmarks.filter((entry) => entry.url !== site.url))}
            />
          ))}
          {bookmarks.length === 0 ? (
            <NouText className="px-2 py-3 text-sm text-zinc-500">{t('web.noBookmarks')}</NouText>
          ) : null}
        </View>
      </ScrollView>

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
                  onPress={() => {
                    setNotice('')
                    setSheet('site')
                  }}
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
