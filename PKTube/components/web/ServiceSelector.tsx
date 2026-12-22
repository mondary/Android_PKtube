import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import Icon from '@react-native-vector-icons/material-design-icons'
import { t } from 'i18next'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { leaveWebBrowser, openWebBrowser } from '@/lib/web'
import { openServiceHome } from '@/lib/service-home'
import {
  FAB_MARGIN,
  FAB_SIZE,
  fabDockPosition,
  fabDockStrip,
  fabFanArc,
  fabFanReach,
  positionForDock,
  resolveFabDock,
} from '@/lib/service-navigation'
import { DEFAULT_WEB_FAB_COLOR } from '@/lib/web-fab-color'
import { NOW_PLAYING_HEIGHT } from '@/lib/now-playing'
import { NouText } from '../NouText'

const SIZE = FAB_SIZE
const MARGIN = FAB_MARGIN
// The dock brings back the original stickers: tilted rounded squares with
// enough padding for the rotation not to clip inside the scroll view.
const STICKER_SIZE = 48
const STICKER_RADIUS = 10
const STICKER_GAP = 6
const STICKER_PAD = 4

const services = [
  { name: 'YouTube', icon: 'youtube', color: '#c91627', url: 'https://m.youtube.com/' },
  { name: 'Music', icon: 'music-circle', color: '#ae173e', url: 'https://music.youtube.com/' },
  { name: 'PK Vidéocaster', icon: 'movie-open-play', color: '#5345aa', url: '' },
  { name: 'X', id: 'x', icon: null, color: '#171717', url: 'https://x.com/' },
  { name: 'Instagram', id: 'instagram', icon: 'instagram', color: '#a32e69', url: 'https://www.instagram.com/' },
  { name: 'Facebook', id: 'facebook', icon: 'facebook', color: '#215da7', url: 'https://www.facebook.com/' },
  { name: 'Paramètres', i18nKey: 'settings.label', icon: 'cog', color: '#4f46e5', url: '' },
] as const

/**
 * The service switcher. It can be dropped anywhere on the screen: the position
 * is kept as fractions of the room it can move in, like the mini player, so it
 * survives a rotation and a restart.
 */
export function ServiceSelector({ hidden = false }: { hidden?: boolean }) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const saved = useValue(settings$.webFabPosition)
  const fabColor = useValue(settings$.webFabColor) || DEFAULT_WEB_FAB_COLOR
  const menuLayout = useValue(settings$.webServiceMenuLayout)
  const enabledServices = useValue(settings$.webServices)
  const nowPlaying = useValue(ui$.webNowPlaying)
  const visibleServices = services.filter((service) => !('id' in service) || enabledServices.includes(service.id))
  const [expanded, setExpanded] = useState(false)
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const stripRef = useRef<ComponentRef<typeof ScrollView>>(null)
  // The selector's parent already sits inside the status bar; only the bottom
  // inset is added to the movement room, as it was before docking.
  const viewport = { width, height, top: 0, bottom: insets.top + insets.bottom + (nowPlaying ? NOW_PLAYING_HEIGHT : 0) }
  const dock = resolveFabDock(saved)
  const { left, top } = fabDockPosition(dock, viewport, SIZE, MARGIN)
  const roomX = Math.max(1, width - SIZE - MARGIN * 2)
  const roomY = Math.max(1, height - viewport.bottom - SIZE - MARGIN * 2)
  const frame = useRef({ left, top, roomX, roomY, expanded: false })
  useEffect(() => {
    frame.current = { left, top, roomX, roomY, expanded }
  })

  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
  const drop = (dx: number, dy: number) => {
    const { left: startLeft, top: startTop, roomX, roomY } = frame.current
    // The button is never left between two edges: the release point picks the
    // nearest side, and the other axis keeps its position along that side.
    const x = clamp((startLeft + dx - MARGIN) / roomX, 1)
    const y = clamp((startTop + dy - MARGIN) / roomY, 1)
    settings$.webFabPosition.set(positionForDock(resolveFabDock({ x, y })))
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

  const fabLeft = left + drag.x
  const fabTop = top + drag.y
  // A corner keeps the quarter-circle that hugs both edges; the middle of an
  // edge opens into a half-circle around the button, always towards the screen.
  const { center: centreAngle, span } = fabFanArc(dock)
  const reach = fabFanReach(dock)
  const point = (index: number) => {
    const count = Math.max(1, visibleServices.length - 1)
    const angle = centreAngle - span / 2 + (index * span) / count
    const centreX = fabLeft + SIZE / 2 + reach * Math.cos(angle)
    const centreY = fabTop + SIZE / 2 + reach * Math.sin(angle)
    return {
      left: Math.min(width - SIZE - MARGIN, Math.max(MARGIN, centreX - SIZE / 2)),
      top: Math.min(height - viewport.bottom - SIZE - MARGIN, Math.max(MARGIN, centreY - SIZE / 2)),
    }
  }

  const button = { position: 'absolute' as const, width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center' as const, justifyContent: 'center' as const }
  // The dock is a strip that opens beside the button, sized to its stickers so
  // it stays attached to it; the button replaces the old separate grip.
  const strip = fabDockStrip(dock, viewport, STICKER_SIZE, SIZE, MARGIN)
  const stripContent =
    visibleServices.length * STICKER_SIZE +
    Math.max(0, visibleServices.length - 1) * STICKER_GAP +
    STICKER_PAD * 2
  const stripLength = Math.min(stripContent, strip.horizontal ? strip.width : strip.height)
  // The extra padding keeps the tilted corners inside the scroll view while
  // the sticker tiles stay aligned with the edge.
  const stripLeft = strip.horizontal
    ? strip.alignEnd
      ? strip.left + strip.width - stripLength
      : strip.left
    : strip.left - STICKER_PAD
  const stripTop = strip.horizontal
    ? strip.top - STICKER_PAD
    : strip.alignEnd
      ? strip.top + strip.height - stripLength
      : strip.top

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

  const renderService = (service: (typeof services)[number], index: number, inArc: boolean) => (
    <Pressable
      key={service.name}
      accessibilityRole="button"
      accessibilityLabel={'i18nKey' in service ? t(service.i18nKey) : service.name}
      style={
        inArc
          ? [button, point(index), { backgroundColor: service.color, elevation: 2 }]
          : {
              width: STICKER_SIZE,
              height: STICKER_SIZE,
              borderRadius: STICKER_RADIUS,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: service.color,
              elevation: 2,
              transform: [{ rotate: index % 2 ? '3deg' : '-3deg' }],
            }
      }
      onPress={() => openService(service)}
    >
      {service.icon ? (
        <Icon name={service.icon} color="white" size={25} />
      ) : (
        <NouText style={{ color: 'white', fontSize: 24 }}>𝕏</NouText>
      )}
    </Pressable>
  )

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 12 }]} pointerEvents="box-none">
      {expanded && (
        <>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: '#0006' }]}
            accessibilityLabel={t('web.closeServices')}
            onPress={() => setExpanded(false)}
          />
          {menuLayout === 'dock' ? (
            <ScrollView
              ref={stripRef}
              style={{
                position: 'absolute',
                left: stripLeft,
                top: stripTop,
                width: strip.horizontal ? stripLength : STICKER_SIZE + STICKER_PAD * 2,
                height: strip.horizontal ? STICKER_SIZE + STICKER_PAD * 2 : stripLength,
              }}
              contentContainerStyle={{
                padding: STICKER_PAD,
                gap: STICKER_GAP,
                flexDirection: strip.horizontal ? 'row' : 'column',
                alignItems: 'center',
              }}
              // The strip is attached at the button end: show that end first
              // when the full dock does not fit.
              onContentSizeChange={() => {
                if (strip.alignEnd) stripRef.current?.scrollToEnd({ animated: false })
              }}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              {(strip.alignEnd ? [...visibleServices].reverse() : visibleServices).map((service, index) => renderService(service, index, false))}
            </ScrollView>
          ) : (
            visibleServices.map((service, index) => renderService(service, index, true))
          )}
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
          style={{ ...button, left: 0, top: 0, backgroundColor: fabColor, elevation: 3 }}
        >
          <Icon name={expanded ? 'close' : 'television'} size={24} color="white" />
        </View>
      </View>
    </View>
  )
}
