import { useEffect, useRef, useState } from 'react'
import { BackHandler, Image, PanResponder, Pressable, ScrollView, Share, StyleSheet, View, useWindowDimensions } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import Icon from '@react-native-vector-icons/material-design-icons'
import { t } from 'i18next'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { leaveWebBrowser, openWebBrowser } from '@/lib/web'
import { openServiceHome } from '@/lib/service-home'
import { DEFAULT_WEB_FAB_COLOR } from '@/lib/web-fab-color'
import { showToast } from '@/lib/toast'
import { NouText } from '../NouText'

const SIZE = 44
const MARGIN = 14

const services = [
  { name: 'YouTube', icon: 'youtube', color: '#c91627', url: 'https://m.youtube.com/' },
  { name: 'Music', icon: 'music-circle', color: '#ae173e', url: 'https://music.youtube.com/' },
  { name: 'PK Vidéocaster', icon: 'movie-open-play', color: '#5345aa', url: '' },
  { name: 'X', id: 'x', icon: null, color: '#171717', url: 'https://x.com/' },
  { name: 'Instagram', id: 'instagram', icon: 'instagram', color: '#a32e69', url: 'https://www.instagram.com/' },
  { name: 'Facebook', id: 'facebook', icon: 'facebook', color: '#215da7', url: 'https://www.facebook.com/' },
  { name: 'Paramètres', i18nKey: 'settings.label', icon: 'cog', color: '#4f46e5', url: '' },
] as const

function StickerServices({ horizontal, services: items, width, height, onSelect }: {
  horizontal: boolean
  services: (typeof services)[number][]
  width: number
  height: number
  onSelect: (service: (typeof services)[number]) => void
}) {
  return (
    <ScrollView
      horizontal={horizontal}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      style={horizontal ? { flexGrow: 0, maxWidth: width } : { flexGrow: 0, maxHeight: Math.max(48, height - 24) }}
      // Rotating a 48px sticker expands its bounding box by about 2.5px.
      // Leave space for both neighbours and for the scroll viewport edges.
      contentContainerStyle={{ padding: 4, flexDirection: horizontal ? 'row' : 'column', gap: 6 }}
    >
      {items.map((service, index) => (
        <Pressable key={service.name} accessibilityRole="button"
          accessibilityLabel={'i18nKey' in service ? t(service.i18nKey) : service.name}
          onPress={() => onSelect(service)}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: service.color, borderRadius: 10, transform: [{ rotate: index % 2 ? '3deg' : '-3deg' }], elevation: 2 }}>
          {service.icon ? <Icon name={service.icon} color="white" size={25} /> : <NouText style={{ color: 'white', fontSize: 24 }}>𝕏</NouText>}
        </Pressable>
      ))}
    </ScrollView>
  )
}

/**
 * The service switcher. It can be dropped anywhere on the screen: the position
 * is kept as fractions of the room it can move in, like the mini player, so it
 * survives a rotation and a restart.
 */
export function ServiceSelector({ hidden = false }: { hidden?: boolean }) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const saved = useValue(settings$.webFabPosition)
  const savedColor = useValue(settings$.webFabColor)
  const mode = useValue(settings$.serviceNavigationMode)
  const edge = useValue(settings$.stickerEdge)
  const immersive = useValue(ui$.webImmersive)
  const enabledServices = useValue(settings$.webServices)
  const servicePreviews = useValue(ui$.webServicePreviews)
  const currentUrl = useValue(ui$.webCurrentUrl)
  const visibleServices = services.filter((service) => !('id' in service) || enabledServices.includes(service.id))
  const [expanded, setExpanded] = useState(false)
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  // Coordinates are relative to the area the button lives in, which already
  // sits below the status bar and above the navigation bar.
  const roomX = Math.max(1, width - SIZE - MARGIN * 2)
  const roomY = Math.max(1, height - insets.top - insets.bottom - SIZE - MARGIN * 2)
  const left = MARGIN + saved.x * roomX
  const top = MARGIN + saved.y * roomY
  const frame = useRef({ left, top, roomX, roomY, expanded: false })
  useEffect(() => {
    frame.current = { left, top, roomX, roomY, expanded }
  })

  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
  const drop = (dx: number, dy: number) => {
    const { left: startLeft, top: startTop, roomX: currentRoomX, roomY: currentRoomY } = frame.current
    settings$.webFabPosition.set({
      x: clamp((startLeft + dx - MARGIN) / currentRoomX, 1),
      y: clamp((startTop + dy - MARGIN) / currentRoomY, 1),
    })
    setDrag({ x: 0, y: 0 })
  }

  const pan = useRef(
    PanResponder.create({
      // The button is the responder from the first touch: a page that swallows
      // moves (social feeds) cannot keep it from being dragged, and a release
      // without movement counts as a tap.
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onPanResponderMove: (_event, gesture) => {
        if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 6) setDrag({ x: gesture.dx, y: gesture.dy })
      },
      onPanResponderRelease: (_event, gesture) => {
        if (Math.abs(gesture.dx) + Math.abs(gesture.dy) < 6) {
          setDrag({ x: 0, y: 0 })
          setExpanded(!frame.current.expanded)
          return
        }
        drop(gesture.dx, gesture.dy)
      },
      onPanResponderTerminate: (_event, gesture) => drop(gesture.dx, gesture.dy),
      onPanResponderTerminationRequest: () => false,
    }),
  ).current

  useEffect(() => {
    if (hidden) setExpanded(false)
  }, [hidden])

  useEffect(() => {
    if (!expanded) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setExpanded(false)
      return true
    })
    return () => subscription.remove()
  }, [expanded])

  if (hidden) return null

  const openService = (service: (typeof services)[number]) => {
    setExpanded(false)
    if (service.name === 'YouTube' || service.name === 'Music') {
      leaveWebBrowser()
      openServiceHome(service.url)
    } else if (service.name === 'Paramètres') {
      ui$.settingsModalOpen.set(true)
    } else {
      openWebBrowser(service.url, 'id' in service ? service.url : '')
    }
  }

  const pageActions = /^https?:\/\//i.test(currentUrl) ? (
    <View style={{ flexDirection: 'row', gap: 8, padding: 12, paddingBottom: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('web.sharePage')}
        onPress={() => { setExpanded(false); void Share.share({ message: currentUrl }) }}
        style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#3f3f46', borderRadius: 12 }}
      >
        <Icon name="share-variant" size={19} color="white" />
        <NouText style={{ color: 'white' }}>{t('web.sharePage')}</NouText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('web.copyPageLink')}
        onPress={() => {
          setExpanded(false)
          void Clipboard.setStringAsync(currentUrl).then(() => showToast(t('web.pageLinkCopied')))
        }}
        style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#3f3f46', borderRadius: 12 }}
      >
        <Icon name="content-copy" size={19} color="white" />
        <NouText style={{ color: 'white' }}>{t('web.copyPageLink')}</NouText>
      </Pressable>
    </View>
  ) : null

  if (mode === 'stickers') {
    const horizontal = edge === 'top' || edge === 'bottom'
    // The root removes its safe-area spacers for browser services, but not for
    // YouTube. Apply the system insets only while that edge-to-edge mode is on.
    const safeTop = immersive ? insets.top : 0
    const safeBottom = immersive ? insets.bottom : 0
    const handle = {
      backgroundColor: '#4f46e5', borderRadius: 8, alignItems: 'center' as const,
      justifyContent: 'center' as const, width: horizontal ? 72 : 18, height: horizontal ? 18 : 72,
    }
    return (
      <View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { zIndex: 12, top: safeTop, bottom: safeBottom }]}
      >
        {expanded && (
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={t('web.closeServices')}
            onPress={() => setExpanded(false)}
          />
        )}
        {expanded && pageActions && (
          <View style={{
            position: 'absolute', left: edge === 'left' ? 78 : 12, right: edge === 'right' ? 78 : 12,
            ...(edge === 'top' ? { bottom: 12 } : { top: 12 }),
            backgroundColor: '#27272a', borderRadius: 16, paddingBottom: 12,
          }}>
            {pageActions}
          </View>
        )}
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            flexDirection: horizontal ? 'column' : 'row',
            alignItems: 'center',
            ...(edge === 'top' ? { top: 0, left: 0, right: 0, alignItems: 'center' as const } : {}),
            ...(edge === 'bottom' ? { bottom: 0, left: 0, right: 0, alignItems: 'center' as const } : {}),
            ...(edge === 'left' ? { left: 0, top: 0, bottom: 0, justifyContent: 'center' as const } : {}),
            ...(edge === 'right' ? { right: 0, top: 0, bottom: 0, justifyContent: 'center' as const } : {}),
          }}
        >
        {(edge === 'bottom' || edge === 'right') && (
          expanded && (
            <StickerServices horizontal={horizontal} services={visibleServices} width={width} height={height - safeTop - safeBottom} onSelect={openService} />
          )
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? t('web.closeServices') : t('web.services')}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={handle}
        >
          <Icon name={expanded ? 'close' : horizontal ? 'dots-horizontal' : 'dots-vertical'} size={16} color="white" />
        </Pressable>
        {(edge === 'top' || edge === 'left') && expanded && (
          <StickerServices horizontal={horizontal} services={visibleServices} width={width} height={height - safeTop - safeBottom} onSelect={openService} />
        )}
        </View>
      </View>
    )
  }

  const fabLeft = left + drag.x
  const fabTop = top + drag.y
  const button = { position: 'absolute' as const, width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center' as const, justifyContent: 'center' as const }

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 12 }]} pointerEvents="box-none">
      {expanded && (
        <>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: '#0006' }]}
            accessibilityRole="button"
            accessibilityLabel={t('web.closeServices')}
            onPress={() => setExpanded(false)}
          />
          <View style={{
            position: 'absolute', left: 16, right: 16,
            top: immersive ? insets.top + 16 : 16,
            bottom: immersive ? insets.bottom + 16 : 16,
            justifyContent: 'center',
          }} pointerEvents="box-none">
          <View style={{ backgroundColor: '#27272a', borderRadius: 18, maxHeight: '100%', flexShrink: 1 }}>
          {pageActions}
          {mode === 'stage' || mode === 'tinder' || mode === 'timeMachine' ? (
            <ScrollView
              horizontal={mode !== 'timeMachine'}
              pagingEnabled={mode === 'tinder'}
              showsHorizontalScrollIndicator
              showsVerticalScrollIndicator
              style={{ flexGrow: 0, flexShrink: 1, backgroundColor: '#27272a', borderRadius: 18 }}
              keyboardShouldPersistTaps="handled"
            >
              {visibleServices.map((service, index) => (
                <View key={service.name} style={{
                  width: mode === 'stage' ? Math.max(1, (width - 32) * 0.72) : Math.max(1, width - 32),
                  paddingHorizontal: mode === 'timeMachine' ? 18 + Math.min(index, 4) * 5 : 18,
                  paddingVertical: mode === 'timeMachine' ? 6 : 18,
                }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'i18nKey' in service ? t(service.i18nKey) : service.name}
                    onPress={() => openService(service)}
                    style={{
                      minHeight: mode === 'timeMachine' ? 120 : Math.min(280, Math.max(120, height - insets.top - insets.bottom - 120)),
                      borderRadius: 20,
                      backgroundColor: service.color,
                      justifyContent: 'space-between',
                      padding: 22,
                    }}
                  >
                    {'id' in service && servicePreviews[service.url]?.image ? (
                      <>
                        <Image
                          source={{ uri: servicePreviews[service.url].image }}
                          style={[StyleSheet.absoluteFill, { borderRadius: 20 }]}
                          resizeMode="cover"
                          accessible={false}
                        />
                        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#0009', borderRadius: 20 }]} />
                      </>
                    ) : null}
                    {service.icon ? (
                      <Icon name={service.icon} color="white" size={44} />
                    ) : (
                      <NouText style={{ color: 'white', fontSize: 42 }}>𝕏</NouText>
                    )}
                    <NouText style={{ color: 'white', fontSize: 23, fontWeight: '700' }}>
                      {'i18nKey' in service ? t(service.i18nKey) : service.name}
                    </NouText>
                    {'id' in service && servicePreviews[service.url]?.title ? (
                      <NouText numberOfLines={1} style={{ color: '#ffffffcc', fontSize: 13 }}>
                        {servicePreviews[service.url].title}
                      </NouText>
                    ) : null}
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : <ScrollView
            style={{ flexGrow: 0, flexShrink: 1, maxHeight: '100%', backgroundColor: '#27272a', borderRadius: 18 }}
            contentContainerStyle={{ padding: 12, gap: 4 }}
            keyboardShouldPersistTaps="handled"
          >
          {visibleServices.map((service) => (
            <Pressable
              key={service.name}
              accessibilityRole="button"
              accessibilityLabel={'i18nKey' in service ? t(service.i18nKey) : service.name}
              style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, borderRadius: 12 }}
              onPress={() => openService(service)}
            >
              <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: service.color, alignItems: 'center', justifyContent: 'center' }}>
              {service.icon ? (
                <Icon name={service.icon} color="white" size={25} />
              ) : (
                <NouText style={{ color: 'white', fontSize: 24 }}>𝕏</NouText>
              )}
              </View>
              <NouText style={{ color: 'white', fontSize: 16, flexShrink: 1 }}>
                {'i18nKey' in service ? t(service.i18nKey) : service.name}
              </NouText>
            </Pressable>
          ))}
          </ScrollView>}
          </View>
          </View>
        </>
      )}
      {!expanded && <View
        {...pan.panHandlers}
        style={{ position: 'absolute', left: fabLeft, top: fabTop, width: SIZE, height: SIZE }}
      >
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={expanded ? t('web.closeMenu') : t('web.services')}
          accessibilityState={{ expanded }}
          style={{ ...button, left: 0, top: 0, backgroundColor: savedColor ?? DEFAULT_WEB_FAB_COLOR, elevation: 3 }}
        >
          <Icon name={expanded ? 'close' : 'television'} size={24} color="white" />
        </View>
      </View>}
    </View>
  )
}
