import React, { useEffect, useRef, useState } from 'react'
import { BackHandler, Modal, Pressable, ScrollView, TextInput, View, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import PKWebModule, { PKWebView, type PKWebViewRef, type PKWebState } from '@/modules/pk-web'
import { ui$ } from '@/states/ui'
import { settings$ } from '@/states/settings'
import { retryNativeViewCall } from '@/lib/native-view-call'
import { closeWebBrowser, ensureAdBlocker, isYouTubeSite, toWebAddress } from '@/lib/web'
import { showToast } from '@/lib/toast'
import { MaterialButton } from '../button/IconButtons'
import { WebExtensions } from './WebExtensions'
import { WebHome } from './WebHome'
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

export const WebBrowser = () => {
  const open = useValue(ui$.webOpen)
  const home = useValue(ui$.webHomeOpen)
  if (!open) return null
  return (
    <Modal visible animationType="slide" onRequestClose={closeWebBrowser} statusBarTranslucent>
      {home ? <WebHome /> : <WebBrowserPage />}
    </Modal>
  )
}

function WebBrowserPage() {
  const target = useValue(ui$.webUrl)
  const extensionsOpen = useValue(ui$.webExtensionsOpen)
  const favorites = useValue(settings$.favoriteSites)
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const [state, setState] = useState<PKWebState>(EMPTY)
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])
  const [address, setAddress] = useState(target)
  const [editing, setEditing] = useState(false)
  const ref = useRef<PKWebViewRef>(null)

  useEffect(() => {
    void ensureAdBlocker()
    // Let Mozilla's store supply upstream updates instead of maintaining add-ons in PKTube.
    void PKWebModule.updateExtensions().catch(() => undefined)
  }, [])

  useEffect(() => {
    void PKWebModule.setPreferredColorScheme(scheme === 'dark' ? 'dark' : 'light').catch(() => undefined)
  }, [scheme])

  useEffect(() => {
    retryNativeViewCall(
      () => ref.current?.loadUrl(target),
      () => ui$.webUrl.get() !== target,
    )
  }, [target])

  // Back goes up the page's own history; at its start it leaves the browser.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (ui$.webExtensionsOpen.get()) {
        ui$.webExtensionsOpen.set(false)
        return true
      }
      const current = stateRef.current
      if (current.fullscreen) {
        void ref.current?.exitFullscreen()
        return true
      }
      if (current.canGoBack) {
        void ref.current?.goBack()
        return true
      }
      closeWebBrowser()
      return true
    })
    return () => subscription.remove()
  }, [])

  const go = (value: string) => {
    setEditing(false)
    void ref.current?.loadUrl(toWebAddress(value))
  }

  return (
    <View
      className="flex-1 bg-white dark:bg-zinc-950"
      style={{ paddingTop: state.fullscreen ? 0 : insets.top }}
    >
      {!state.fullscreen && (
        <View className="flex-row items-center border-b border-zinc-200 dark:border-zinc-800">
          <MaterialButton
            name="arrow-back"
            disabled={!state.canGoBack}
            onPress={() => void ref.current?.goBack()}
            accessibilityLabel={t('web.back')}
          />
          <TextInput
            className="h-10 flex-1 rounded-full bg-zinc-100 px-3 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
            value={address}
            onChangeText={setAddress}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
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
            onPress={() => void (state.loading ? ref.current?.stop() : ref.current?.reload())}
            accessibilityLabel={state.loading ? t('web.stop') : t('web.reload')}
          />
          <MaterialButton
            name="extension"
            onPress={() => ui$.webExtensionsOpen.set(true)}
            accessibilityLabel={t('web.extensions')}
          />
          <MaterialButton name="close" onPress={closeWebBrowser} accessibilityLabel={t('web.close')} />
        </View>
      )}
      {!state.fullscreen && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="border-b border-zinc-200 dark:border-zinc-800"
        >
          <Pressable
            onPress={() => ui$.webHomeOpen.set(true)}
            className="px-3 py-2"
            accessibilityRole="button"
            accessibilityLabel="PK Vidéocaster"
          >
            <NouText className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">PK</NouText>
          </Pressable>
          {favorites.filter((site) => !isYouTubeSite(site.url)).map((site) => {
            const active = Boolean(state.url) && state.url.startsWith(site.url)
            return (
              <Pressable
                key={`${site.name}-${site.url}`}
                onPress={() => void ref.current?.loadUrl(site.url)}
                className={`px-3 py-2 ${active ? 'border-b-2 border-indigo-500' : ''}`}
                accessibilityRole="button"
              >
                <NouText
                  className={
                    active
                      ? 'text-sm font-semibold text-indigo-600 dark:text-indigo-300'
                      : 'text-sm text-zinc-600 dark:text-zinc-400'
                  }
                >
                  {site.name}
                </NouText>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
      <View className="flex-1">
        <PKWebView
          ref={ref}
          style={{ flex: 1 }}
          onNavigate={(event) => {
            setState(event.nativeEvent)
            if (!editing) setAddress(event.nativeEvent.url)
          }}
          onMessage={(event) => {
            if (event.nativeEvent.type === 'download') showToast(t('web.downloadStarted'))
          }}
        />
        {state.loading && state.progress < 100 ? (
          <View className="absolute left-0 right-0 top-0 h-0.5 bg-zinc-200 dark:bg-zinc-800">
            <View className="h-full bg-red-600" style={{ width: `${Math.max(4, state.progress)}%` }} />
          </View>
        ) : null}
        {extensionsOpen ? (
          <WebExtensions
            desktop={state.desktop}
            onDesktopMode={(enabled) => void ref.current?.setDesktopMode(enabled)}
          />
        ) : null}
      </View>
    </View>
  )
}
