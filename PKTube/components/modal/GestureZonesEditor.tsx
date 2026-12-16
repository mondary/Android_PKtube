import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { PanResponder, Pressable, View, useColorScheme, type GestureResponderHandlers, type ViewInstance } from 'react-native'
import { clsx } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { settings$ } from '@/states/settings'
import {
  GESTURE_SENSITIVITY_DEFAULT,
  GESTURE_SIDE_MAX,
  GESTURE_ZONE_MIN,
  gestureHudStyles,
  gestureSensitivityChoices,
  gestureSensitivityLabels,
  type GestureAction,
  type GestureHudStyle,
} from '@/lib/gesture-zones'
import { NouText } from '../NouText'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { t } from 'i18next'

const ACTIONS: GestureAction[] = ['brightness', 'volume', 'none']
const HANDLE_WIDTH = 28

const zoneTint = (action: GestureAction) => {
  if (action === 'brightness') return 'rgba(129,140,248,0.4)'
  if (action === 'volume') return 'rgba(52,211,153,0.32)'
  return 'rgba(255,255,255,0.06)'
}

const zoneIcon = (action: GestureAction): MaterialIconsIconName =>
  action === 'brightness' ? 'brightness-6' : action === 'volume' ? 'volume-up' : 'remove'

const zoneLabel = (action: GestureAction) => t(`settings.gestureZones.actions.${action}`)

const hudLabel = (style: GestureHudStyle) => t(`settings.gestureZones.hudPositions.${style}`)

/** One of the mutually exclusive choices of a setting, drawn as a lit chip. */
const Chip: React.FC<{ label: string; selected: boolean; onPress: () => void; description: string }> = ({
  label,
  selected,
  onPress,
  description,
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{ selected }}
    accessibilityLabel={description}
    className={clsx(
      'rounded-lg px-2.5 py-1.5 active:opacity-70',
      selected ? 'bg-indigo-600' : 'bg-zinc-100 dark:bg-zinc-900',
    )}
  >
    <NouText className={clsx('text-xs font-semibold', selected ? 'text-white' : 'text-zinc-600 dark:text-zinc-300')}>
      {label}
    </NouText>
  </Pressable>
)

/** A setting of the gestures: its name, what it changes, and its choices. */
const Choice: React.FC<{
  icon: MaterialIconsIconName
  title: string
  hint: string
  children: React.ReactNode
}> = ({ icon, title, hint, children }) => {
  const isDark = useColorScheme() !== 'light'
  return (
    <View className="mt-4">
      <View className="flex-row items-start gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-950">
          <MaterialIcons name={icon} size={18} color={isDark ? '#d4d4d8' : '#475569'} />
        </View>
        <View className="flex-1">
          <NouText className="font-medium">{title}</NouText>
          <NouText className="mt-1 text-xs leading-4 text-zinc-600 dark:text-zinc-400">{hint}</NouText>
        </View>
      </View>
      <View className="mt-2 flex-row flex-wrap justify-end gap-1.5">{children}</View>
    </View>
  )
}

const Handle: React.FC<{
  position: number
  dragging: boolean
  pan: GestureResponderHandlers
  handleRef: Ref<ViewInstance>
}> = ({ position, dragging, pan, handleRef }) => (
  <View
    ref={handleRef}
    {...pan}
    style={{
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: position - HANDLE_WIDTH / 2,
      width: HANDLE_WIDTH,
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
 *
 * During a drag only native props move. Routing every touch move through
 * React state made Android rebuild the whole editor on each frame, which
 * showed as blinking zones instead of a fluid handle.
 */
export const GestureZonesEditor: React.FC = () => {
  const settings = useValue(settings$)
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState<'left' | 'right' | null>(null)
  const leftZoneRef = useRef<ViewInstance>(null)
  const rightZoneRef = useRef<ViewInstance>(null)
  const middleRef = useRef<ViewInstance>(null)
  const leftHandleRef = useRef<ViewInstance>(null)
  const rightHandleRef = useRef<ViewInstance>(null)
  const committed = useRef({ leftEnd: 40, rightStart: 60, width: 0 })
  const dragStart = useRef({ x: 0, leftEnd: 40, rightStart: 60 })
  const draft = useRef<{ leftEnd: number; rightStart: number } | null>(null)

  useEffect(() => {
    committed.current = {
      leftEnd: settings.gestureLeftEnd,
      rightStart: settings.gestureRightStart,
      width,
    }
  })

  const paint = (zones: { leftEnd: number; rightStart: number }) => {
    const total = committed.current.width
    if (total <= 0) return
    const left = (zones.leftEnd / 100) * total
    const right = (zones.rightStart / 100) * total
    leftZoneRef.current?.setNativeProps({ style: { width: left } })
    rightZoneRef.current?.setNativeProps({ style: { width: total - right } })
    leftHandleRef.current?.setNativeProps({ style: { left: left - HANDLE_WIDTH / 2 } })
    rightHandleRef.current?.setNativeProps({ style: { left: right - HANDLE_WIDTH / 2 } })
    middleRef.current?.setNativeProps({ style: { left, width: right - left } })
  }

  const move = (which: 'left' | 'right', pageX: number) => {
    const { width: total } = committed.current
    if (total <= 0) return
    const delta = ((pageX - dragStart.current.x) / total) * 100
    const next = which === 'left'
      ? {
          leftEnd: Math.max(
            GESTURE_ZONE_MIN,
            Math.min(Math.round(dragStart.current.leftEnd + delta), dragStart.current.rightStart - GESTURE_ZONE_MIN),
          ),
          rightStart: dragStart.current.rightStart,
        }
      : {
          leftEnd: dragStart.current.leftEnd,
          rightStart: Math.max(
            dragStart.current.leftEnd + GESTURE_ZONE_MIN,
            Math.min(Math.round(dragStart.current.rightStart + delta), 100 - GESTURE_ZONE_MIN),
          ),
        }
    draft.current = next
    paint(next)
  }

  const commit = () => {
    const done = draft.current
    draft.current = null
    setDragging(null)
    if (!done) return
    settings$.gestureLeftEnd.set(done.leftEnd)
    settings$.gestureRightStart.set(done.rightStart)
  }

  const makePan = (which: 'left' | 'right') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (_event, gesture) => {
        dragStart.current = {
          x: gesture.x0,
          leftEnd: committed.current.leftEnd,
          rightStart: committed.current.rightStart,
        }
        draft.current = {
          leftEnd: committed.current.leftEnd,
          rightStart: committed.current.rightStart,
        }
        setDragging(which)
      },
      onPanResponderMove: (_event, gesture) => move(which, gesture.moveX),
      onPanResponderRelease: commit,
      onPanResponderTerminate: commit,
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
    draft.current = null
    settings$.gestureLeftEnd.set(40)
    settings$.gestureRightStart.set(60)
    settings$.gestureLeftAction.set('brightness')
    settings$.gestureRightAction.set('volume')
    settings$.gestureSensitivity.set(GESTURE_SENSITIVITY_DEFAULT)
    settings$.streamGestureHud.set('center')
  }

  const leftWidth = (settings.gestureLeftEnd / 100) * width
  const rightLeft = (settings.gestureRightStart / 100) * width

  return (
    <View>
      <View
        onLayout={(event) => {
          const next = event.nativeEvent.layout.width
          setWidth(next)
          committed.current = { ...committed.current, width: next }
        }}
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
          ref={leftZoneRef}
          accessibilityRole="button"
          accessibilityLabel={`${zoneLabel(settings.gestureLeftAction)} — ${t('settings.gestureZones.left')}`}
          onPress={() => cycle('left')}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: leftWidth,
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
          ref={rightZoneRef}
          accessibilityRole="button"
          accessibilityLabel={`${zoneLabel(settings.gestureRightAction)} — ${t('settings.gestureZones.right')}`}
          onPress={() => cycle('right')}
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: width - rightLeft,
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
          ref={middleRef}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: leftWidth,
            width: Math.max(0, rightLeft - leftWidth),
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
        <Handle
          position={leftWidth}
          dragging={dragging === 'left'}
          pan={leftPan.panHandlers}
          handleRef={leftHandleRef}
        />
        <Handle
          position={rightLeft}
          dragging={dragging === 'right'}
          pan={rightPan.panHandlers}
          handleRef={rightHandleRef}
        />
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
      <Choice
        icon="speed"
        title={t('settings.gestureZones.sensitivity')}
        hint={t('settings.gestureZones.sensitivityHint')}
      >
        {gestureSensitivityChoices.map((choice, index) => (
          <Chip
            key={gestureSensitivityLabels[index]}
            label={gestureSensitivityLabels[index]}
            selected={choice === settings.gestureSensitivity}
            description={`${t('settings.gestureZones.sensitivity')} ${gestureSensitivityLabels[index]}`}
            onPress={() => settings$.gestureSensitivity.set(choice)}
          />
        ))}
      </Choice>
      <Choice icon="space-dashboard" title={t('settings.gestureZones.hud')} hint={t('settings.gestureZones.hudHint')}>
        {gestureHudStyles.map((style) => (
          <Chip
            key={style}
            label={hudLabel(style)}
            selected={style === settings.streamGestureHud}
            description={`${t('settings.gestureZones.hud')} ${hudLabel(style)}`}
            onPress={() => settings$.streamGestureHud.set(style)}
          />
        ))}
      </Choice>
    </View>
  )
}
