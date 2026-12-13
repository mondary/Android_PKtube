import { Pressable, ScrollView, View, useColorScheme } from 'react-native'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useState, type ReactNode } from 'react'
import { clsx, isAndroid, isWeb, nIf } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { auth$ } from '@/states/auth'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { openWebBrowser } from '@/lib/web'
import { t } from 'i18next'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { queryClient } from '@/lib/query/client'
import { getReleaseFeedQuery } from '@/lib/query/changelog'
import { mainClient } from '@/lib/main-client'
import { NouText } from '../NouText'
import { NouLink } from '../link/NouLink'
import {
  SettingsAppearanceContent,
  SettingsGeneralContent,
  SettingsNetworkContent,
  SettingsPkContent,
  SettingsServiceNavigationContent,
  SettingsToolsContent,
  SettingsTransferContent,
  SettingsYouTubeContent,
} from './SettingsModalTabSettings'
import { SettingsChangelogContent } from './SettingsModalTabChangelog'
import { FaqContent } from './FaqContent'
import { SettingsUserStylesContent } from './SettingsUserStylesContent'
import { SettingsBlocklistContent } from './SettingsBlocklistContent'
import { useTwColor } from '@/lib/theme'
import { SettingsScrollContext, useSettingsScrollView } from './settings-scroll'
import { Segmented } from '../picker/Segmented'

const repo = 'https://github.com/mondary/Android_PKtube'
// PKTube keeps its own donation link only: the upstream Sponsors, Liberapay,
// PayPal and Stripe belong to NouTube's author, not this project.
const donateLinks = [
  { label: 'Ko-fi · PKTube', detail: 'ko-fi.com/pouark', url: 'https://ko-fi.com/pouark' },
]
export const surfaceCls =
  'overflow-hidden rounded-[24px] bg-white dark:bg-zinc-900'
export const sectionLabelCls = 'mb-2 px-1 text-[11px] uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-500'
export const iconWrapCls =
  'h-10 w-10 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-950'

export type SettingsPage =
  | 'home'
  | 'youtube'
  | 'player'
  | 'interface'
  | 'general'
  | 'network'
  | 'system'
  | 'transfer'
  | 'tools'
  | 'sync'
  | 'changelog'
  | 'faq'

export const SettingsSection: React.FC<React.PropsWithChildren<{ label?: string; badge?: ReactNode }>> = ({ label, badge, children }) => {
  return (
    <View>
      {label ? (
        <View className="flex-row items-center gap-2">
          <NouText className={sectionLabelCls}>{label}</NouText>
          {badge}
        </View>
      ) : null}
      {children}
    </View>
  )
}

export const SettingsNavRow: React.FC<{
  title: string
  description: string
  icon: MaterialIconsIconName
  meta?: string
  badge?: ReactNode
  onPress: () => void
  isLast?: boolean
}> = ({ title, description, icon, meta, badge, onPress, isLast = false }) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  return (
    <Pressable
      onPress={onPress}
      className={clsx(
        'flex-row items-center gap-3 px-4 py-4 active:bg-zinc-200/80 dark:active:bg-zinc-800/80',
        !isLast && 'border-b-2 border-zinc-100 dark:border-zinc-950',
      )}
    >
      <View className={iconWrapCls}>
        <MaterialIcons name={icon} color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
      </View>
      <View className="flex-1">
        <View className="flex-row items-center gap-2">
          <NouText className="flex-1 font-medium">{title}</NouText>
          {badge ? <View className="shrink-0">{badge}</View> : null}
          {meta ? (
            <NouText className="text-xs uppercase tracking-[0.16em] text-zinc-600 dark:text-zinc-500">{meta}</NouText>
          ) : null}
        </View>
        <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{description}</NouText>
      </View>
      <MaterialIcons name="chevron-right" color={isDark ? tw('zinc-500') : tw('zinc-600')} size={20} />
    </Pressable>
  )
}

export const SettingsExternalRow: React.FC<{
  title: string
  detail: string
  href: string
  icon?: MaterialIconsIconName
  isLast?: boolean
}> = ({ title, detail, href, icon = 'open-in-new', isLast = false }) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  return (
    <NouLink href={href}>
      <View
        className={clsx(
          'flex-row items-center gap-3 px-4 py-4',
          !isLast && 'border-b-2 border-zinc-100 dark:border-zinc-950',
        )}
      >
        <View className={iconWrapCls}>
          <MaterialIcons name={icon} color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
        </View>
        <View className="flex-1">
          <NouText className="font-medium">{title}</NouText>
          <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{detail}</NouText>
        </View>
        <MaterialIcons name="chevron-right" color={isDark ? tw('zinc-500') : tw('zinc-600')} size={20} />
      </View>
    </NouLink>
  )
}

/** A disclosure, not a page: the content stays at the same settings level. */
const SettingsCollapsible: React.FC<{
  title: string
  description: string
  icon: MaterialIconsIconName
  children: ReactNode
  defaultOpen?: boolean
}> = ({ title, description, icon, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen)
  const tw = useTwColor()
  const isDark = useColorScheme() !== 'light'
  return (
    <View>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className={surfaceCls}
      >
        <View className="flex-row items-center gap-3 px-4 py-4">
          <View className={iconWrapCls}>
            <MaterialIcons name={icon} color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
          </View>
          <View className="flex-1">
            <NouText className="font-medium">{title}</NouText>
            <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{description}</NouText>
          </View>
          <MaterialIcons name={open ? 'expand-less' : 'expand-more'} color={isDark ? tw('zinc-400') : tw('zinc-600')} size={22} />
        </View>
      </Pressable>
      {open ? <View className="mt-3">{children}</View> : null}
    </View>
  )
}

export interface SettingsTreeHandle {
  /* Pops one page, or reports that the tree is already at its root and the
   * host has to decide what a back press means. */
  back: () => boolean
}

/*
 * The settings pages and the stack that walks between them, with no opinion on
 * what contains them: the app mounts this inside SettingsModal, the browser
 * extension mounts it as its options page.
 */
export const SettingsTree = forwardRef<
  SettingsTreeHandle,
  {
    version: string
    /* Rendered at the root, where there is no page to go back to. A page that
     * is nothing but settings has nowhere to go, and passes nothing. */
    onExit?: () => void
    /* Signing in is the one thing a host can own: the browser extension goes
     * through its background rather than the web login this page links to. */
    renderSync?: () => React.ReactNode
    /* Downloads, cookies, proxy and other shell-owned tools do not have an
     * extension counterpart. */
    showShellTools?: boolean
  }
>(({ version, onExit, renderSync, showShellTools = true }, ref) => {
  const tw = useTwColor()
  const { user } = useValue(auth$)
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const [pageStack, setPageStack] = useState<SettingsPage[]>(['home'])
  const { scroller, scrollViewProps } = useSettingsScrollView()
  const [importingList, setImportingList] = useState(false)
  const [importingTakeout, setImportingTakeout] = useState(false)
  const [updateSupported, setUpdateSupported] = useState(false)
  const updateChannel = useValue(settings$.updateChannel)

  const currentPage = pageStack[pageStack.length - 1]
  const canGoBack = pageStack.length > 1

  useEffect(() => {
    void queryClient.prefetchQuery(getReleaseFeedQuery())
  }, [])

  useEffect(() => {
    let active = true
    mainClient
      .isUpdateSupported()
      .then((supported) => {
        if (active) setUpdateSupported(supported)
      })
      .catch(() => {
        if (active) setUpdateSupported(false)
      })
    return () => {
      active = false
    }
  }, [])

  const pushPage = useCallback((page: SettingsPage) => {
    setPageStack((stack) => (stack[stack.length - 1] === page ? stack : stack.concat(page)))
  }, [])

  const popPage = useCallback(() => {
    setPageStack((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack))
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      back: () => {
        if (pageStack.length <= 1) {
          return false
        }
        popPage()
        return true
      },
    }),
    [pageStack.length, popPage],
  )

  const pageMeta = {
    home: { title: t('settings.label') },
    youtube: { title: t('settings.groupYouTube') },
    player: { title: t('settings.categoryPlayer') },
    interface: { title: t('settings.categoryInterface') },
    general: { title: t('settings.categoryGeneral') },
    network: { title: t('settings.categoryNetwork') },
    system: { title: t('settings.categorySystem') },
    transfer: { title: t('settings.transfer') },
    tools: { title: t('settings.tools') },
    sync: { title: t('sync.label') },
    changelog: { title: t('changelog.label') },
    faq: { title: t('about.faq') },
  } satisfies Record<SettingsPage, { title: string }>

  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        return (
          <View className="gap-6">
            <View className={surfaceCls}>
              <View className="flex-row items-center gap-3 px-5 py-5">
                <View className={iconWrapCls}>
                  <MaterialIcons name="system-update" color={isDark ? tw('zinc-300') : tw('slate-600')} size={20} />
                </View>
                <View className="flex-1">
                  <NouText className="text-[11px] uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-500">
                    PKTube
                  </NouText>
                  <NouText className="mt-1 text-lg font-semibold tracking-tight">v{version}</NouText>
                </View>
                {nIf(
                  updateSupported,
                  <Segmented
                    options={[t('update.channel.stable'), t('update.channel.dev')]}
                    selectedIndex={updateChannel === 'dev' ? 1 : 0}
                    size={1}
                    onChange={(index) => settings$.updateChannel.set(index === 1 ? 'dev' : 'stable')}
                  />,
                )}
              </View>
              {nIf(
                updateSupported,
                <Pressable
                  onPress={() => ui$.updateModalOpen.set(true)}
                  className="mx-5 mb-5 flex-row items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-3 active:bg-indigo-700"
                >
                  <MaterialIcons name="system-update" color="white" size={18} />
                  <NouText className="font-semibold text-white">{t('update.check')}</NouText>
                </Pressable>,
              )}
            </View>
            {/* What the update button promises: the newest notes, right under it. */}
            <SettingsSection label={t('changelog.label')}>
              <SettingsChangelogContent limit={1} />
              <View className={surfaceCls}>
                <SettingsNavRow
                  title={t('changelog.seeAll')}
                  description={t('changelog.hint')}
                  icon="notes"
                  onPress={() => pushPage('changelog')}
                  isLast
                />
              </View>
            </SettingsSection>
            <View className={surfaceCls}>
              <SettingsNavRow
                title={t('settings.groupYouTube')}
                description={t('settings.categoryYouTubeHint')}
                icon="smart-display"
                onPress={() => pushPage('youtube')}
              />
              <SettingsNavRow
                title={t('settings.categoryPlayer')}
                description={t('settings.categoryPlayerHint')}
                icon="tune"
                onPress={() => pushPage('player')}
              />
              <SettingsNavRow
                title={t('settings.categoryInterface')}
                description={t('settings.categoryInterfaceHint')}
                icon="palette"
                onPress={() => pushPage('interface')}
              />
              <SettingsNavRow
                title={t('settings.categoryGeneral')}
                description={t('settings.categoryGeneralHint')}
                icon="settings"
                onPress={() => pushPage('general')}
              />
              <SettingsNavRow
                title={t('settings.categoryNetwork')}
                description={t('settings.categoryNetworkHint')}
                icon="wifi"
                onPress={() => pushPage('network')}
              />
              <SettingsNavRow
                title={t('settings.categorySystem')}
                description={t('settings.categorySystemHint')}
                icon="folder"
                meta={`v${version}`}
                onPress={() => pushPage('system')}
                isLast
              />
            </View>
          </View>
        )

      case 'youtube':
        return (
          <View className="gap-6">
            <SettingsCollapsible
              title={t('settings.blocklist.label')}
              description={t('settings.blocklist.hint')}
              icon="block"
            >
              <SettingsBlocklistContent />
            </SettingsCollapsible>
            <SettingsCollapsible
              title={t('settings.userStyles.label')}
              description={t('settings.userStyles.hint')}
              icon="brush"
            >
              <SettingsUserStylesContent />
            </SettingsCollapsible>
            <SettingsYouTubeContent />
          </View>
        )

      case 'player':
        return <SettingsPkContent />

      case 'interface':
        return (
          <View className="gap-6">
            {nIf(isAndroid, <SettingsServiceNavigationContent />)}
            <SettingsAppearanceContent />
          </View>
        )

      case 'general':
        return <SettingsGeneralContent />

      case 'network':
        return <SettingsNetworkContent />

      case 'system':
        return (
          <View className="gap-6">
            <SettingsSection label={t('settings.data')}>
              <View className={surfaceCls}>
                {nIf(
                  !isWeb,
                  <SettingsNavRow
                    title={t('menus.localHistory')}
                    description={t('settings.historyHint')}
                    icon="history"
                    onPress={() => ui$.historyModalOpen.set(true)}
                  />,
                )}
                <SettingsNavRow
                  title={t('settings.transfer')}
                  description={t('settings.transferHint')}
                  icon="import-export"
                  onPress={() => pushPage('transfer')}
                  isLast={!renderSync}
                />
                {nIf(
                  !!renderSync,
                  <SettingsNavRow
                    title={t('sync.label')}
                    description={user?.email || t('settings.syncHintShort')}
                    icon="sync"
                    onPress={() => pushPage('sync')}
                    isLast
                  />,
                )}
              </View>
            </SettingsSection>
            {nIf(
              showShellTools,
              <SettingsSection label={t('settings.maintenance', 'Maintenance')}>
                <View className={surfaceCls}>
                  <SettingsNavRow
                    title={t('settings.tools')}
                    description={t('settings.toolsHint')}
                    icon="build"
                    onPress={() => pushPage('tools')}
                    isLast
                  />
                </View>
              </SettingsSection>,
            )}
            <SettingsSection label={t('about.help')}>
              <View className={surfaceCls}>
                <SettingsNavRow
                  title={t('about.faq')}
                  description={t('about.faqHint')}
                  icon="help-outline"
                  onPress={() => pushPage('faq')}
                  isLast
                />
              </View>
            </SettingsSection>
            <SettingsSection label={t('about.label')}>
              <View className={surfaceCls}>
                <View className="flex-row items-center gap-3 border-b-2 border-zinc-100 px-4 py-4 dark:border-zinc-950">
                  <View className={iconWrapCls}>
                    <MaterialIcons name="info-outline" color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
                  </View>
                  <View className="flex-1">
                    <NouText className="font-medium">PKTube</NouText>
                    <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">v{version}</NouText>
                  </View>
                </View>
                <SettingsExternalRow
                  title="GitHub"
                  detail="github.com/mondary/Android_PKtube"
                  href={repo}
                  icon="code"
                />
                {donateLinks.map((item, index) => (
                  <SettingsExternalRow
                    key={item.url}
                    title={item.label}
                    detail={item.detail}
                    href={item.url}
                    isLast={index === donateLinks.length - 1}
                  />
                ))}
              </View>
            </SettingsSection>
          </View>
        )

      case 'transfer':
        return (
          <SettingsTransferContent
            importingList={importingList}
            setImportingList={setImportingList}
            importingTakeout={importingTakeout}
            setImportingTakeout={setImportingTakeout}
          />
        )

      case 'tools':
        return (
          <View className="gap-6">
            <SettingsToolsContent />
            {nIf(
              isAndroid && showShellTools,
              <SettingsSection label={t('web.extensions')}>
                <View className={surfaceCls}>
                  <SettingsNavRow
                    title={t('web.extensions')}
                    description={t('settings.extensionsHint')}
                    icon="extension"
                    onPress={() => {
                      ui$.settingsModalOpen.set(false)
                      openWebBrowser()
                      ui$.webExtensionsOpen.set(true)
                    }}
                    isLast
                  />
                </View>
              </SettingsSection>,
            )}
          </View>
        )

      case 'sync':
        return renderSync ? renderSync() : null

      case 'changelog':
        return <SettingsChangelogContent />

      case 'faq':
        return <FaqContent />

      default: {
        // Adding a SettingsPage without a case here is a compile error rather than a blank page.
        const unhandled: never = currentPage
        return unhandled
      }
    }
  }

  const showBackButton = canGoBack || Boolean(onExit)

  return (
    <View className="flex-1 bg-zinc-100 dark:bg-zinc-950">
      <View className="px-3 py-3">
        <View className="flex-row items-center gap-2">
          {showBackButton ? (
            <Pressable
              onPress={() => {
                if (canGoBack) {
                  popPage()
                  return
                }
                onExit?.()
              }}
              className="h-11 w-11 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-900"
            >
              <MaterialIcons name={canGoBack ? 'arrow-back' : 'close'} color={isDark ? 'white' : tw('gray-900')} size={22} />
            </Pressable>
          ) : null}
          <View className="flex-1">
            <NouText className="text-lg font-semibold">{pageMeta[currentPage].title}</NouText>
          </View>
        </View>
      </View>

      <SettingsScrollContext.Provider value={scroller}>
        <ScrollView className="flex-1" {...scrollViewProps}>
          <View className={clsx('px-4 py-5', isWeb && 'mx-auto w-full max-w-3xl')}>
            {renderPage()}
            <View className="h-16" />
          </View>
        </ScrollView>
      </SettingsScrollContext.Provider>
    </View>
  )
})

SettingsTree.displayName = 'SettingsTree'
