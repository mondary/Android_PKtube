import React, { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, TextInput, View } from 'react-native'
import { Image } from 'expo-image'
import PKWebModule, { type InstalledExtension } from '@/modules/pk-web'
import { ui$ } from '@/states/ui'
import {
  fetchSuggestedExtensions,
  openWebBrowser,
  readDisabledExtensions,
  searchExtensions,
  writeDisabledExtensions,
  type StoreExtension,
} from '@/lib/web'
import { NouText } from '../NouText'
import { MaterialButton } from '../button/IconButtons'
import { t } from 'i18next'
import { openBrowserAsync } from 'expo-web-browser'

const Row = ({ item, action }: { item: { title: string; detail: string; icon?: string }; action: React.ReactNode }) => (
  <View className="flex-row items-center gap-3 px-4 py-3">
    {item.icon ? (
      <Image source={{ uri: item.icon }} style={{ width: 40, height: 40 }} contentFit="contain" />
    ) : (
      <View className="h-10 w-10 items-center justify-center rounded-full bg-indigo-500/20">
        <NouText className="text-lg font-semibold text-indigo-600 dark:text-indigo-300">
          {item.title.slice(0, 1)}
        </NouText>
      </View>
    )}
    <View className="flex-1">
      <NouText className="font-medium" numberOfLines={1}>
        {item.title}
      </NouText>
      <NouText className="text-xs text-zinc-500 dark:text-zinc-400" numberOfLines={2}>
        {item.detail}
      </NouText>
    </View>
    {action}
  </View>
)

const Action = ({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) => (
  <Pressable
    onPress={onPress}
    disabled={busy}
    accessibilityRole="button"
    className="min-w-[5.5rem] items-center rounded-full bg-indigo-600 px-3 py-2 active:opacity-70 disabled:opacity-40"
  >
    {busy ? (
      <ActivityIndicator size="small" color="white" />
    ) : (
      <NouText className="text-sm font-semibold text-white">{label}</NouText>
    )}
  </Pressable>
)

const Heading = ({ children }: { children: React.ReactNode }) => (
  <NouText className="px-4 pb-1 pt-5 text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-500">
    {children}
  </NouText>
)

/** Add-ons of the Firefox store: the ad blockers are theirs to maintain, not PKTube's. */
export const WebExtensions = ({
  desktop,
  pageUrl,
  onDesktopMode,
  showPage = true,
}: {
  desktop: boolean
  pageUrl: string
  onDesktopMode: (enabled: boolean) => void
  /** The page-level controls only make sense inside PK Vidéocaster. */
  showPage?: boolean
}) => {
  const [installed, setInstalled] = useState<InstalledExtension[]>([])
  const [disabledIds, setDisabledIds] = useState<string[]>([])
  const [suggested, setSuggested] = useState<StoreExtension[]>([])
  const [results, setResults] = useState<StoreExtension[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    const [list, disabled] = await Promise.all([PKWebModule.listExtensions(), readDisabledExtensions()])
    setInstalled(list)
    setDisabledIds(disabled)
  }, [])

  useEffect(() => {
    void refresh().catch(() => undefined)
    void fetchSuggestedExtensions()
      .then(setSuggested)
      .catch(() => undefined)
  }, [refresh])

  const run = async (key: string, task: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    try {
      await task()
      if (done) setNotice(done)
      await refresh()
    } catch {
      setNotice(t('web.actionFailed'))
    }
    setBusy(null)
  }

  const isInstalled = (item: StoreExtension) => installed.some((entry) => entry.id === item.guid)

  const install = (item: StoreExtension) =>
    void run(item.slug, () => PKWebModule.installExtension(item.url), t('web.installed'))

  const toggle = (extension: InstalledExtension) => {
    const disable = !disabledIds.includes(extension.id)
    void run(extension.id, async () => {
      if (disable) {
        await PKWebModule.disableExtension(extension.id)
        await writeDisabledExtensions([...disabledIds, extension.id])
      } else {
        await PKWebModule.enableExtension(extension.id)
        await writeDisabledExtensions(disabledIds.filter((id) => id !== extension.id))
      }
    })
  }

  const remove = (extension: InstalledExtension) => {
    Alert.alert(extension.name, t('web.uninstallConfirm'), [
      { text: t('buttons.cancel'), style: 'cancel' },
      {
        text: t('web.uninstall'),
        style: 'destructive',
        onPress: () => void run(extension.id, () => PKWebModule.uninstallExtension(extension.id)),
      },
    ])
  }

  const updateAll = () =>
    void run('update', async () => {
      const updates = await PKWebModule.updateExtensions()
      setNotice(t(updates.length ? 'web.upToDate' : 'web.nothingInstalled'))
    })

  const storeRow = (item: StoreExtension) => (
    <Row
      key={item.slug}
      item={{ title: item.name, detail: item.summary, icon: item.icon }}
      action={
        <Action
          label={isInstalled(item) ? t('web.added') : t('web.install')}
          busy={busy === item.slug}
          onPress={() => install(item)}
        />
      }
    />
  )

  return (
    <View className="absolute inset-0 bg-white dark:bg-zinc-950">
      <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
        <MaterialButton name="arrow-back" onPress={() => ui$.webExtensionsOpen.set(false)} accessibilityLabel={t('web.back')} />
        <NouText className="flex-1 text-lg font-semibold">{t('web.extensions')}</NouText>
        <MaterialButton
          name="store"
          onPress={() => {
            openWebBrowser('https://addons.mozilla.org/firefox/extensions/')
          }}
          accessibilityLabel={t('web.store')}
        />
        <Action label={t('web.updateAll')} onPress={updateAll} busy={busy === 'update'} />
        <View className="w-3" />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
        <View className="flex-row items-center gap-2 px-4 pt-3">
          <TextInput
            className="h-10 flex-1 rounded-full bg-zinc-100 px-4 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => query.trim() && void run('search', async () => setResults(await searchExtensions(query)))}
            placeholder={t('web.searchStore')}
            placeholderTextColor="#71717a"
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t('web.searchStore')}
          />
        </View>
        {!showPage ? (
          <NouText className="px-4 pt-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            {t('web.extensionsHint')}
          </NouText>
        ) : null}
        {notice ? <NouText className="px-4 pt-3 text-sm text-zinc-500 dark:text-zinc-400">{notice}</NouText> : null}
        {busy === 'search' ? (
          <ActivityIndicator className="pt-6" color="#71717a" />
        ) : results ? (
          results.length ? (
            results.map(storeRow)
          ) : (
            <NouText className="px-4 pt-6 text-zinc-500 dark:text-zinc-400">{t('web.noResults')}</NouText>
          )
        ) : (
          <>
            <Heading>{t('web.suggested')}</Heading>
            {suggested.map(storeRow)}
          </>
        )}
        <Heading>{t('web.installedExtensions')}</Heading>
        {installed.length ? (
          installed.map((extension) => (
            <Row
              key={extension.id}
              item={{ title: extension.name, detail: `${extension.version} — ${extension.description}` }}
              action={
                <View className="flex-row items-center gap-2">
                  <Switch
                    value={!disabledIds.includes(extension.id)}
                    onValueChange={() => toggle(extension)}
                    disabled={busy !== null}
                    accessibilityLabel={t('web.enable')}
                  />
                  <Pressable
                    onPress={() => remove(extension)}
                    disabled={busy !== null}
                    accessibilityRole="button"
                    accessibilityLabel={t('web.uninstall')}
                    className="h-10 w-10 items-center justify-center rounded-full active:bg-zinc-100 disabled:opacity-40 dark:active:bg-zinc-800"
                  >
                    <NouText className="text-sm text-red-600 dark:text-red-400">{t('web.remove')}</NouText>
                  </Pressable>
                </View>
              }
            />
          ))
        ) : (
          <NouText className="px-4 pt-2 text-zinc-500 dark:text-zinc-400">{t('web.nothingInstalled')}</NouText>
        )}
        {showPage && (
          <>
            <Heading>{t('web.page')}</Heading>
            {pageUrl.startsWith('https://') && <Pressable accessibilityRole="button" className="px-4 py-3"
              onPress={() => void openBrowserAsync(pageUrl).catch(() => setNotice(t('web.actionFailed')))}>
              <NouText className="font-medium">{t('web.systemBrowser')}</NouText>
              <NouText className="text-sm text-zinc-500">{t('web.systemBrowserHint')}</NouText>
            </Pressable>}
            <View className="flex-row items-center justify-between px-4 py-3">
              <NouText className="font-medium">{t('web.desktopMode')}</NouText>
              <Switch
                value={desktop}
                onValueChange={onDesktopMode}
                accessibilityLabel={t('web.desktopMode')}
              />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  )
}
