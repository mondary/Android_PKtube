import { useEffect, useRef, useState } from 'react'
import { BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import Icon from '@react-native-vector-icons/material-design-icons'
import { t } from 'i18next'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { leaveWebBrowser, openWebBrowser } from '@/lib/web'
import { openServiceHome } from '@/lib/service-home'
import { DEFAULT_WEB_FAB_COLOR } from '@/lib/web-fab-color'
import { NouText } from '../NouText'

const SIZE = 44
const MARGIN = 14
// Seven 44 px petals fit a quarter-circle at this radius without overlapping.
const REACH = 180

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
      contentContainerStyle={{ padding: 3, flexDirection: horizontal ? 'row' : 'column', gap: 2 }}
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
  const visibleServices = services.filter((service) => !('id' in service) || enabledServices.includes(service.id))
  const [expanded, setExpanded] = useState(false)
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  // Coordinates are relative to the area the button lives in, which already
  // sits below the status bar and above the navigation bar.
  const roomX = Math.max(1, width - SIZE - MARGIN * 2)
  const roomY = Math.max(1, height - insets.top - insets.bottom - SIZE - MARGIN * 2)
  const left = MARGIN + saved.x * roomX
  const top = MARGIN + saved.y * roomY
  const frame = useRef({ left, top, expanded: false })
  useEffect(() => {
    frame.current = { left, top, expanded }
  })

  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
  const drop = (dx: number, dy: number) => {
    const { left: startLeft, top: startTop } = frame.current
    settings$.webFabPosition.set({
      x: clamp((startLeft + dx - MARGIN) / roomX, 1),
      y: clamp((startTop + dy - MARGIN) / roomY, 1),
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
  // The fan opens towards the middle of the screen, whichever corner the
  // button was dropped in.
  const dirX = fabLeft + SIZE / 2 < width / 2 ? 1 : -1
  const dirY = fabTop + SIZE / 2 < height / 2 ? 1 : -1
  const point = (index: number) => {
    const angle = (index * Math.PI) / (2 * Math.max(1, visibleServices.length - 1))
    const centreX = fabLeft + SIZE / 2 + dirX * REACH * Math.cos(angle)
    const centreY = fabTop + SIZE / 2 + dirY * REACH * Math.sin(angle)
    return {
      left: Math.min(width - SIZE - MARGIN, Math.max(MARGIN, centreX - SIZE / 2)),
      top: Math.min(height - insets.top - insets.bottom - SIZE - MARGIN, Math.max(MARGIN, centreY - SIZE / 2)),
    }
  }

  const button = { position: 'absolute' as const, width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center' as const, justifyContent: 'center' as const }

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 12 }]} pointerEvents="box-none">
      {expanded && (
        <>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: '#0006' }]}
            accessibilityLabel={t('web.closeServices')}
            onPress={() => setExpanded(false)}
          />
          {visibleServices.map((service, index) => (
            <Pressable
              key={service.name}
              accessibilityRole="button"
              accessibilityLabel={'i18nKey' in service ? t(service.i18nKey) : service.name}
              style={{ ...button, ...point(index), backgroundColor: service.color, elevation: 2 }}
              onPress={() => openService(service)}
            >
              {service.icon ? (
                <Icon name={service.icon} color="white" size={25} />
              ) : (
                <NouText style={{ color: 'white', fontSize: 24 }}>𝕏</NouText>
              )}
            </Pressable>
          ))}
        </>
      )}
      <View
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
      </View>
    </View>
  )
}
