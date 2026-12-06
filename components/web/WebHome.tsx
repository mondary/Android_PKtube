import React, { useState } from 'react'
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { updateUrl } from '@/states/ui'
import { settings$, type FavoriteSite } from '@/states/settings'
import { closeWebBrowser, isYouTubeSite, openWebBrowser } from '@/lib/web'
import { NouText } from '../NouText'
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

const SiteCard = ({ site, index, onRemove }: { site: FavoriteSite; index: number; onRemove: () => void }) => {
  const [iconFailed, setIconFailed] = useState(false)
  let icon = ''
  try { icon = `${new URL(site.url).origin}/favicon.ico` } catch {}
  return (
  <Pressable
    onPress={() => open(site.url)}
    className="m-1 flex-1 items-center gap-2 rounded-2xl border border-zinc-200 bg-white px-3 py-4 active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:active:bg-zinc-800"
  >
    <View
      className="h-12 w-12 items-center justify-center rounded-full"
      style={{ backgroundColor: colors[index % colors.length] + '22' }}
    >
      {icon && !iconFailed ? (
        <Image source={{ uri: icon }} onError={() => setIconFailed(true)} style={{ width: 28, height: 28 }} />
      ) : (
        <NouText className="text-lg font-bold" style={{ color: colors[index % colors.length] }}>
          {site.name.slice(0, 1).toUpperCase()}
        </NouText>
      )}
    </View>
    <NouText className="text-sm font-medium" numberOfLines={1}>
      {site.name}
    </NouText>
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

export const WebHome = () => {
  const favorites = useValue(settings$.favoriteSites)
  const bookmarks = useValue(settings$.webBookmarks)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')

  const addSite = () => {
    const cleanUrl = normalizeUrl(url)
    const cleanName = name.trim() || cleanUrl.replace(/^https?:\/\//i, '')
    if (!cleanUrl || !cleanName) return
    settings$.favoriteSites.set([...favorites, { name: cleanName, url: cleanUrl }])
    setName('')
    setUrl('')
  }

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 24 }}>

        <NouText className="mx-4 mt-6 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
          {t('web.favorites')}
        </NouText>
        <View className="flex-row flex-wrap px-3 pt-2">
          {favorites.map((site, index) => (
            <SiteCard
              key={`${site.name}-${site.url}`}
              site={site}
              index={index}
              onRemove={() => settings$.favoriteSites.set(favorites.filter((entry) => entry.url !== site.url))}
            />
          ))}
        </View>

        <NouText className="mx-4 mt-6 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
          {t('web.bookmarks')}
        </NouText>
        <View className="flex-row flex-wrap px-3 pt-2">
          {bookmarks.map((site, index) => (
            <SiteCard
              key={`bookmark-${site.url}`}
              site={site}
              index={index + favorites.length}
              onRemove={() =>
                settings$.webBookmarks.set(bookmarks.filter((entry) => entry.url !== site.url))
              }
            />
          ))}
          {bookmarks.length === 0 ? (
            <NouText className="px-2 py-3 text-sm text-zinc-500">{t('web.noBookmarks')}</NouText>
          ) : null}
        </View>

        <NouText className="mx-4 mt-6 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
          {t('web.addSite')}
        </NouText>
        <View className="mx-4 mt-2 gap-2">
          <TextInput
            className="h-10 rounded-xl bg-white px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
            value={name}
            onChangeText={setName}
            placeholder={t('web.siteName')}
            placeholderTextColor="#71717a"
            accessibilityLabel={t('web.siteName')}
          />
          <TextInput
            className="h-10 rounded-xl bg-white px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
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
            className="h-10 items-center justify-center rounded-xl bg-zinc-900 active:opacity-70 dark:bg-zinc-100"
            accessibilityRole="button"
          >
            <NouText className="text-sm font-semibold text-white dark:text-zinc-900">{t('web.add')}</NouText>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  )
}
