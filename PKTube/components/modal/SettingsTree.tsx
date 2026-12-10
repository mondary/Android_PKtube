import { Pressable, ScrollView, View, useColorScheme } from 'react-native'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useState, type ReactNode } from 'react'
import { clsx, isAndroid, isWeb, nIf } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { auth$ } from '@/states/auth'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { openWebBrowser } from '@/lib/web'
import { t } from 'i18next'
import { capitalize } from 'es-toolkit'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { queryClient } from '@/lib/query/client'
import { getReleaseFeedQuery } from '@/lib/query/changelog'
import { mainClient } from '@/lib/main-client'
import { showToast } from '@/lib/toast'
import { NouText } from '../NouText'
import { NouLink } from '../link/NouLink'
import { SettingsModalTabSync } from './SettingsModalTabSync'
import {
  SettingsActionRow,
  SettingsAppearanceContent,
  SettingsFabColorContent,
  SettingsPreferencesContent,
  SettingsToolsContent,
  SettingsTransferContent,
  SettingsYouTubeContent,
} from './SettingsModalTabSettings'
import { SettingsChangelogContent } from './SettingsModalTabChangelog'
import { SettingsPkContent } from './SettingsModalTabSettings'
import { FaqContent } from './FaqContent'
import { SettingsUserStylesContent } from './SettingsUserStylesContent'
import { SettingsBlocklistContent } from './SettingsBlocklistContent'
import { useTwColor } from '@/lib/theme'
import { SettingsScrollContext, useSettingsScrollView } from './settings-scroll'
import { Segmented } from '../picker/Segmented'
import { PkBadge } from './PkBadge'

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
  | 'system'
  | 'blocklist'
  | 'styles'
  | 'tools'
  | 'transfer'
  | 'sync'
  | 'about'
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

function formatPlanLabel(plan?: string) {
  return plan ? capitalize(plan) : 'Free'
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
  const { user, plan } = useValue(auth$)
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
    system: { title: t('settings.categorySystem') },
    blocklist: { title: t('settings.blocklist.label') },
    styles: { title: t('settings.userStyles.label') },
    tools: { title: t('settings.tools') },
    transfer: { title: t('settings.transfer') },
    sync: { title: t('sync.label') },
    about: { title: t('about.label') },
    changelog: { title: t('changelog.label') },
    faq: { title: t('about.faq') },
  } satisfies Record<SettingsPage, { title: string }>

  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        return (
          <View className="gap-6">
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
                title={t('settings.categorySystem')}
                description={t('settings.categorySystemHint')}
                icon="folder"
                meta={`v${version}`}
                onPress={() => pushPage('system')}
                isLast
              />
            </View>
            <NouText className="text-center text-xs text-zinc-500 dark:text-zinc-600">PKTube v{version}</NouText>
          </View>
        )

      case 'youtube':
        return (
          <View className="gap-6">
            <SettingsSection label={t('settings.customization')}>
              <View className={surfaceCls}>
                <SettingsNavRow
                  title={t('settings.blocklist.label')}
                  description={t('settings.blocklist.hint')}
                  icon="block"
                  onPress={() => pushPage('blocklist')}
                />
                <SettingsNavRow
                  title={t('settings.userStyles.label')}
                  description={t('settings.userStyles.hint')}
                  icon="brush"
                  onPress={() => pushPage('styles')}
                  isLast
                />
              </View>
            </SettingsSection>
            <SettingsYouTubeContent />
          </View>
        )

      case 'player':
        return <SettingsPkContent />

      case 'interface':
        return (
          <View className="gap-6">
            {nIf(isAndroid, <SettingsFabColorContent />)}
            <SettingsAppearanceContent />
          </View>
        )

      case 'general':
        return (
          <View className="gap-6">
            <SettingsPreferencesContent />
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
            {nIf(
              !!renderSync,
              <SettingsSection label={t('sync.label')}>
                <View className={surfaceCls}>
                  <SettingsNavRow
                    title={t('sync.label')}
                    description={user?.email || t('settings.syncHintShort')}
                    icon="sync"
                    meta={formatPlanLabel(plan)}
                    onPress={() => pushPage('sync')}
                    isLast
                  />
                </View>
              </SettingsSection>,
            )}
          </View>
        )

      case 'system':
        return (
          <View className="gap-6">
            <SettingsSection label={t('settings.data')}>
              <View className={surfaceCls}>
                <SettingsNavRow
                  title={t('settings.transfer')}
                  description={t('settings.transferHint')}
                  icon="import-export"
                  onPress={() => pushPage('transfer')}
                  isLast={!showShellTools && isWeb}
                />
                {nIf(
                  !isWeb,
                  <SettingsNavRow
                    title={t('menus.localHistory')}
                    description={t('settings.historyHint')}
                    icon="history"
                    onPress={() => ui$.historyModalOpen.set(true)}
                    isLast={!showShellTools}
                  />,
                )}
                {nIf(
                  showShellTools,
                  <SettingsNavRow
                    title={t('settings.tools')}
                    description={t('settings.toolsHint')}
                    icon="build"
                    onPress={() => pushPage('tools')}
                    isLast
                  />,
                )}
              </View>
            </SettingsSection>
            <SettingsSection label={t('about.label')}>
              <View className={surfaceCls}>
                <SettingsNavRow
                  title={t('about.label')}
                  description={t('about.hint')}
                  icon="info-outline"
                  meta={`v${version}`}
                  onPress={() => pushPage('about')}
                  isLast
                />
              </View>
            </SettingsSection>
          </View>
        )

      case 'blocklist':
        return <SettingsBlocklistContent />

      case 'styles':
        return <SettingsUserStylesContent />

      case 'tools':
        return <SettingsToolsContent />

      case 'transfer':
        return (
          <SettingsTransferContent
            importingList={importingList}
            setImportingList={setImportingList}
            importingTakeout={importingTakeout}
            setImportingTakeout={setImportingTakeout}
          />
        )

      case 'sync':
        return renderSync ? renderSync() : <SettingsModalTabSync />

      case 'changelog':
        return <SettingsChangelogContent />

      case 'faq':
        return <FaqContent />

      case 'about':
        return (
          <View className="gap-6">
            <View className="rounded-[28px] bg-white dark:bg-zinc-900 px-5 py-5">
              <NouText className="text-[11px] uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-500">
                PKTube
              </NouText>
              <NouText className="mt-2 text-xl font-semibold tracking-tight">v{version}</NouText>
            </View>

            <SettingsSection label={t('about.updates')}>
              <View className={surfaceCls}>
                {nIf(
                  updateSupported,
                  <>
                    <View className="flex-row items-center gap-3 border-b-2 border-zinc-100 px-4 py-4 dark:border-zinc-950">
                      <View className={iconWrapCls}>
                        <MaterialIcons name="science" color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
                      </View>
                      <View className="flex-1">
                        <NouText className="font-medium">{t('update.channel.label')}</NouText>
                        <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                          {t('update.channel.hint')}
                        </NouText>
                      </View>
                      <Segmented
                        options={[t('update.channel.stable'), t('update.channel.dev')]}
                        selectedIndex={updateChannel === 'dev' ? 1 : 0}
                        size={1}
                        onChange={(index) => settings$.updateChannel.set(index === 1 ? 'dev' : 'stable')}
                      />
                    </View>
                    <SettingsActionRow
                      label={t('update.check')}
                      description={`v${version} · ${t('update.checkHint')}`}
                      icon="system-update"
                      onPress={() => ui$.updateModalOpen.set(true)}
                    />
                  </>,
                )}
                <SettingsNavRow
                  title={t('changelog.label')}
                  description={t('changelog.hint')}
                  icon="notes"
                  onPress={() => pushPage('changelog')}
                  isLast
                />
              </View>
            </SettingsSection>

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

            <SettingsSection label={t('about.code')}>
              <View className={surfaceCls}>
                <SettingsExternalRow title="GitHub" detail="github.com/mondary/Android_PKtube" href={repo} icon="code" isLast />
              </View>
            </SettingsSection>

            <SettingsSection label={t('about.donate')}>
              <View className={surfaceCls}>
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
