import { useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, Pressable, View, useColorScheme, type GestureResponderHandlers } from 'react-native'
import { clsx } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { settings$ } from '@/states/settings'
import { GESTURE_SIDE_MAX, GESTURE_ZONE_MIN, type GestureAction } from '@/lib/gesture-zones'
import { NouText } from '../NouText'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { t } from 'i18next'

const ACTIONS: GestureAction[] = ['brightness', 'volume', 'none']

const zoneTint = (action: GestureAction) => {
  if (action === 'brightness') return 'rgba(129,140,248,0.4)'
  if (action === 'volume') return 'rgba(52,211,153,0.32)'
  return 'rgba(255,255,255,0.06)'
}

const zoneIcon = (action: GestureAction): MaterialIconsIconName =>
  action === 'brightness' ? 'brightness-6' : action === 'volume' ? 'volume-up' : 'remove'

const zoneLabel = (action: GestureAction) => t(`settings.gestureZones.actions.${action}`)

const Handle: React.FC<{
  which: 'left' | 'right'
  position: number
  dragging: boolean
  pan: GestureResponderHandlers
}> = ({ which, position, dragging, pan }) => (
  <View
    {...pan}
    style={{
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: `${position}%`,
      width: 28,
      marginLeft: -14,
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <View
      style={{
        width: 4,
        height: '58%',
        borderRadius: 2,
        backgroundColor: dragging ? '#818cf8' : 'rgba(255,255,255,0.85)',
      }}
    />
    <View
      style={{
        position: 'absolute',
        top: 4,
        width: 16,
        height: 16,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: dragging ? '#818cf8' : 'rgba(255,255,255,0.85)',
      }}
    >
      <MaterialIcons name="drag-handle" size={14} color="#101013" />
    </View>
  </View>
)

/**
 * A mock player with the gesture zones drawn over it: drag the two handles to
 * set the width of each side zone, tap a zone to cycle its action. The middle
 * always stays free for the player's own controls.
 */
export const GestureZonesEditor: React.FC = () => {
  const settings = useValue(settings$)
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState<'left' | 'right' | null>(null)
  const [draft, setDraft] = useState<{ leftEnd: number; rightStart: number } | null>(null)
  const zones = draft ?? { leftEnd: settings.gestureLeftEnd, rightStart: settings.gestureRightStart }
  const committed = useRef({ leftEnd: 40, rightStart: 60, width: 0 })
  const draftRef = useRef<{ leftEnd: number; rightStart: number } | null>(null)
  useEffect(() => {
    committed.current = { ...zones, width }
  })

  const move = (which: 'left' | 'right', x: number) => {
    const { width: bar } = committed.current
    if (bar <= 0) return
    const percent = Math.round((x / bar) * 100)
    const base = draftRef.current ?? { leftEnd: committed.current.leftEnd, rightStart: committed.current.rightStart }
    const next = which === 'left'
      ? { ...base, leftEnd: Math.max(GESTURE_ZONE_MIN, Math.min(percent, base.rightStart - GESTURE_ZONE_MIN)) }
      : {
          ...base,
          rightStart: Math.max(base.leftEnd + GESTURE_ZONE_MIN, Math.min(percent, 100 - GESTURE_ZONE_MIN)),
        }
    draftRef.current = next
    setDraft(next)
  }

  const commit = () => {
    const done = draftRef.current
    draftRef.current = null
    setDraft(null)
    if (!done) return
    settings$.gestureLeftEnd.set(done.leftEnd)
    settings$.gestureRightStart.set(done.rightStart)
  }

  const makePan = (which: 'left' | 'right') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        setDragging(which)
        move(which, event.nativeEvent.locationX)
      },
      onPanResponderMove: (event) => move(which, event.nativeEvent.locationX),
      onPanResponderRelease: () => {
        setDragging(null)
        commit()
      },
      onPanResponderTerminate: () => {
        setDragging(null)
        commit()
      },
    })
  const leftPan = useMemo(() => makePan('left'), [])
  const rightPan = useMemo(() => makePan('right'), [])

  const cycle = (which: 'left' | 'right') => {
    const left = settings.gestureLeftAction
    const right = settings.gestureRightAction
    const index = ACTIONS.indexOf(which === 'left' ? left : right)
    let next = ACTIONS[(index + 1) % ACTIONS.length]
    const other = which === 'left' ? right : left
    if (next !== 'none' && next === other) {
      next = ACTIONS[(index + 2) % ACTIONS.length]
    }
    if (which === 'left') settings$.gestureLeftAction.set(next)
    else settings$.gestureRightAction.set(next)
  }

  const reset = () => {
    settings$.gestureLeftEnd.set(40)
    settings$.gestureRightStart.set(60)
    settings$.gestureLeftAction.set('brightness')
    settings$.gestureRightAction.set('volume')
  }

  return (
    <View>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ aspectRatio: 16 / 9, borderRadius: 14, overflow: 'hidden', backgroundColor: '#101013' }}
      >
        {/* Fake player chrome: a playing triangle and a timeline, for scale. */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MaterialIcons name="play-arrow" size={30} color="rgba(255,255,255,0.4)" />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: 9,
            height: 3,
            borderRadius: 2,
            backgroundColor: 'rgba(255,255,255,0.22)',
          }}
        >
          <View style={{ width: '34%', height: 3, borderRadius: 2, backgroundColor: '#818cf8' }} />
        </View>
        {/* The zones themselves: tap one to cycle its action. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${zoneLabel(settings.gestureLeftAction)} — ${t('settings.gestureZones.left')}`}
          onPress={() => cycle('left')}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${zones.leftEnd}%`,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            backgroundColor: zoneTint(settings.gestureLeftAction),
            borderRightWidth: 1,
            borderRightColor: 'rgba(255,255,255,0.18)',
          }}
        >
          <MaterialIcons name={zoneIcon(settings.gestureLeftAction)} size={18} color="#ffffff" />
          <NouText style={{ color: '#ffffff', fontSize: 9, fontWeight: '600' }}>
            {zoneLabel(settings.gestureLeftAction)}
          </NouText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${zoneLabel(settings.gestureRightAction)} — ${t('settings.gestureZones.right')}`}
          onPress={() => cycle('right')}
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: `${100 - zones.rightStart}%`,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            backgroundColor: zoneTint(settings.gestureRightAction),
            borderLeftWidth: 1,
            borderLeftColor: 'rgba(255,255,255,0.18)',
          }}
        >
          <MaterialIcons name={zoneIcon(settings.gestureRightAction)} size={18} color="#ffffff" />
          <NouText style={{ color: '#ffffff', fontSize: 9, fontWeight: '600' }}>
            {zoneLabel(settings.gestureRightAction)}
          </NouText>
        </Pressable>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${zones.leftEnd}%`,
            width: `${zones.rightStart - zones.leftEnd}%`,
            top: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <NouText style={{ color: 'rgba(255,255,255,0.4)', fontSize: 9 }}>
            {t('settings.gestureZones.middle')}
          </NouText>
        </View>
        <Handle which="left" position={zones.leftEnd} dragging={dragging === 'left'} pan={leftPan.panHandlers} />
        <Handle which="right" position={zones.rightStart} dragging={dragging === 'right'} pan={rightPan.panHandlers} />
      </View>
      <View className="mt-2 flex-row items-start justify-between gap-3">
        <NouText className="flex-1 text-xs leading-4 text-zinc-600 dark:text-zinc-400">
          {t('settings.gestureZones.editorHint')}
        </NouText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('settings.gestureZones.reset')}
          onPress={reset}
          className={clsx(
            'self-start rounded-lg px-2 py-1 active:bg-zinc-200/80 dark:active:bg-zinc-800/80',
            isDark ? 'bg-zinc-900' : 'bg-zinc-100',
          )}
        >
          <NouText className="text-xs font-medium">{t('settings.gestureZones.reset')}</NouText>
        </Pressable>
      </View>
    </View>
  )
}
