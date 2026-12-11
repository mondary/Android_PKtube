import '@/lib/i18n'
import './global.css'

import { StatusBar } from 'expo-status-bar'
import { settings$ } from '@/states/settings'
import { AppState, Appearance, View, useColorScheme } from 'react-native'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { useObserveEffect, useValue } from '@legendapp/state/react'
import { Slot } from 'expo-router'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useEffect } from 'react'
import { ui$ } from '@/states/ui'
import { nIf } from '@/lib/utils'
import { applyPalette, getDynamicPalette } from '@/lib/dynamic-palette'
import { dynamicPalette$ } from '@/lib/theme'
import { syncFeedNotificationTask } from '@/lib/feed-notifications'
import { listenUpdateChecks, syncUpdateCheckTask } from '@/lib/update-checker'

function RootLayoutContent() {
  const feedsEnabled = useValue(settings$.feedsEnabled)
  const feedNotificationsEnabled = useValue(settings$.feedNotificationsEnabled)
  useEffect(() => {
    const reconcile = () => {
      void syncFeedNotificationTask().catch((error) => console.error('Feed background task registration failed:', error))
      void syncUpdateCheckTask().catch((error) => console.error('Update background task registration failed:', error))
    }
    reconcile()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reconcile()
    })
    const stopUpdateChecks = listenUpdateChecks()
    return () => {
      subscription.remove()
      stopUpdateChecks()
    }
  }, [feedsEnabled, feedNotificationsEnabled])

  useObserveEffect(settings$.theme, ({ value }) => {
    Appearance.setColorScheme?.(value ?? 'unspecified')
  })

  const forceWebDarkMode = useValue(settings$.forceWebDarkMode)
  useEffect(() => {
    ;(NouTubeViewModule as { setWebDarkMode?: (enabled: boolean) => void }).setWebDarkMode?.(forceWebDarkMode)
  }, [forceWebDarkMode])

  const dynamicColor = useValue(settings$.dynamicColor)
  useEffect(() => {
    const update = () => {
      const palette = dynamicColor ? getDynamicPalette() : null
      if (JSON.stringify(palette) !== JSON.stringify(dynamicPalette$.peek())) {
        dynamicPalette$.set(palette)
        applyPalette(palette)
      }
    }
    update()
    // The wallpaper may have changed while the app was in the background.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && update())
    return () => sub.remove()
  }, [dynamicColor])

  useEffect(() => {
    return () => {
      ;(NouTubeViewModule as any).exit?.()
    }
  }, [])

  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const pageTheme = useValue(ui$.pageTheme)
  const pageIsDark = pageTheme === 'dark' || (pageTheme === 'system' && isDark)
  const pageBackground = pageIsDark ? '#0f0f0f' : '#f9f9f9'
  const pictureInPicture = useValue(ui$.pictureInPicture)
  const immersive = useValue(ui$.webImmersive)

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: pageBackground,
        paddingLeft: pictureInPicture || immersive ? 0 : insets.left,
        paddingRight: pictureInPicture || immersive ? 0 : insets.right,
      }}
    >
      <StatusBar style={(immersive ? colorScheme === 'dark' : pageIsDark) ? 'light' : 'dark'} />
      {nIf(
        !pictureInPicture && !immersive,
        <View style={{ backgroundColor: pageBackground, height: insets.top, zIndex: 10 }} />,
      )}
      <Slot />
      {nIf(
        !pictureInPicture && !immersive,
        <View style={{ backgroundColor: pageBackground, height: insets.bottom }} />,
      )}
    </View>
  )
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <RootLayoutContent />
    </SafeAreaProvider>
  )
}
