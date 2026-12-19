import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Modal, PanResponder, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import PKWebModule from '@/modules/pk-web'
import { cast$, refreshCastStatus } from '@/states/cast'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { castActiveYouTubeVideo, castWebStream } from '@/lib/web'
import { castErrorKey } from '@/lib/cast'
import { streamLabel } from '@/lib/web-streams'
import { useActivePageUrl } from '@/lib/hooks/useActivePageUrl'
import { extractYouTubeCastTarget } from '@/lib/youtube-cast'
import { MaterialButton } from '../button/IconButtons'
import { NouText } from '../NouText'

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

// Track the finger locally. A slider release is one remote command, not a queue of
// network requests that continue changing the TV after the user lets go.
function Slider({ label, value, max, step, format, onCommit, disabled = false }: {
  label: string
  value: number
  max: number
  step: number
  format: (value: number) => string
  onCommit: (value: number) => void
  disabled?: boolean
}) {
  const [preview, setPreview] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const current = Math.min(max, Math.max(0, preview ?? value))
  const ratio = max > 0 ? current / max : 0
  const pan = React.useMemo(() => {
    const at = (x: number) => Math.min(1, Math.max(0, x / Math.max(1, width))) * max
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onPanResponderGrant: e => setPreview(at(e.nativeEvent.locationX)),
      onPanResponderMove: e => setPreview(at(e.nativeEvent.locationX)),
      onPanResponderRelease: e => {
        setPreview(null)
        onCommit(at(e.nativeEvent.locationX))
      },
      onPanResponderTerminate: () => setPreview(null),
    })
  }, [width, max, disabled, onCommit])
  return (
    <View className="flex-1">
      <View className="flex-row items-center justify-between">
        <NouText className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">{label}</NouText>
        <NouText className="text-xs font-bold" style={{ fontVariant: ['tabular-nums'] }}>
          {format(current)}{max > 1 ? ` / ${format(max)}` : ''}
        </NouText>
      </View>
      <View {...pan.panHandlers} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole={disabled ? 'progressbar' : 'adjustable'} accessibilityLabel={label}
        accessibilityValue={{ text: format(current) }}
        accessibilityActions={disabled ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => onCommit(Math.max(0, Math.min(max, current + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
        className="h-10 justify-center">
        <View pointerEvents="none" className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700">
          <View className="h-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400" style={{ width: `${ratio * 100}%` }} />
        </View>
        {!disabled && <View pointerEvents="none" className="absolute h-4 w-4 rounded-full bg-indigo-600 dark:bg-indigo-300"
          style={{ left: Math.max(0, width - 16) * ratio }} />}
      </View>
    </View>
  )
}

const percent = (level: number) => `${Math.round(level * 100)} %`

const BUBBLE_MARGIN = 12
// Room kept under the bubble for the bottom bars of the pages it floats over.
const BUBBLE_FOOTER = 58

/**
 * The minimized remote. It goes wherever it is dropped and stays there, as
 * fractions of the room it can move in, like the mini player.
 */
function CastBubble({ device, playing, onOpen, onToggle }: {
  device: string
  playing?: boolean
  onOpen: () => void
  onToggle: () => void
}) {
  const position = useValue(settings$.castBubblePosition)
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState({ dx: 0, dy: 0 })
  const maxWidth = Math.max(0, width - insets.left - insets.right - BUBBLE_MARGIN * 2)
  const roomX = Math.max(0, maxWidth - size.width)
  const roomY = Math.max(0, height - insets.top - insets.bottom - BUBBLE_FOOTER - size.height - BUBBLE_MARGIN)
  const pan = useMemo(() => {
    const drop = (_event: unknown, { dx, dy }: { dx: number; dy: number }) => {
      settings$.castBubblePosition.set({
        x: roomX ? Math.min(1, Math.max(0, position.x + dx / roomX)) : position.x,
        y: roomY ? Math.min(1, Math.max(0, position.y + dy / roomY)) : position.y,
      })
      setDrag({ dx: 0, dy: 0 })
    }
    return PanResponder.create({
      // Capture after movement so the buttons still receive taps.
      onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
      onPanResponderMove: (_event, gesture) => setDrag({ dx: gesture.dx, dy: gesture.dy }),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    })
  }, [roomX, roomY, position])
  return (
    <View onLayout={({ nativeEvent: { layout: { width, height } } }) => {
      setSize(old => old.width === width && old.height === height ? old : { width, height })
    }} {...pan.panHandlers}
      className="absolute flex-row items-center rounded-full bg-indigo-700 pl-4 pr-1"
      style={{
        left: insets.left + BUBBLE_MARGIN, top: insets.top + BUBBLE_MARGIN, maxWidth, elevation: 8, zIndex: 30,
        opacity: size.width ? 1 : 0,
        transform: [
          { translateX: Math.min(roomX, Math.max(0, position.x * roomX + drag.dx)) },
          { translateY: Math.min(roomY, Math.max(0, position.y * roomY + drag.dy)) },
        ],
      }}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={t('web.castRemote')} accessibilityHint={t('web.castBubbleHint')}
        className="h-12 shrink flex-row items-center gap-2 pr-2">
        <MaterialIcons name="cast-connected" size={21} color="white" />
        <NouText numberOfLines={1} className="max-w-[148px] shrink text-sm font-bold text-white">{device}</NouText>
      </Pressable>
      <MaterialButton name={playing ? 'pause' : 'play-arrow'} color="white" onPress={onToggle} accessibilityRole="button"
        accessibilityLabel={t(playing ? 'web.pause' : 'web.play')} />
    </View>
  )
}

export function CastRemoteModal() {
  const supported = PKWebModule.castSupported === true
  const status = useValue(cast$.status)
  const open = useValue(cast$.remoteOpen)
  const picking = useValue(cast$.pickerOpen)
  const connecting = useValue(cast$.connecting)
  const streams = useValue(cast$.streams)
  const webOpen = useValue(ui$.webOpen)
  const webMini = useValue(ui$.webMini)
  const activePageUrl = useActivePageUrl()
  const insets = useSafeAreaInsets()
  const holding = useRef(false)
  const [boosting, setBoosting] = useState(false)
  const [rejected, setRejected] = useState(false)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')

  const command = useCallback(async (action: string, value = 0) => {
    const ok = await PKWebModule.castControl(action, value).catch(() => false)
    setRejected(!ok)
    await refreshCastStatus()
    return ok
  }, [])
  const seek = useCallback((ms: number) => void command('seek', ms), [command])
  const volume = useCallback((level: number) => void command('volume', level), [command])
  const brightness = useCallback((level: number) => void command('brightness', level), [command])
  const release = useCallback(() => {
    if (!holding.current) return
    holding.current = false
    setBoosting(false)
    void command('boost', 0)
  }, [command])

  useEffect(() => {
    if (!supported) return
    void refreshCastStatus()
    const change = AppState.addEventListener('change', state => {
      setForeground(state === 'active')
      if (state === 'active') void refreshCastStatus()
      else release()
    })
    const blur = AppState.addEventListener('blur', release)
    return () => { change.remove(); blur.remove(); release() }
  }, [supported, release])

  useEffect(() => {
    if (!supported || !foreground || !status.connected || connecting) return
    // Only one outstanding native read, even while the TV is slow to answer.
    let live = true
    const tick = async () => {
      await refreshCastStatus()
      if (live) timer = setTimeout(tick, open ? 800 : 3000)
    }
    let timer = setTimeout(tick, open ? 800 : 3000)
    return () => { live = false; clearTimeout(timer) }
  }, [supported, foreground, status.connected, open, connecting])

  useEffect(() => {
    if (!open || !status.connected) release()
  }, [open, status.connected, release])

  if (!supported) return null
  const close = () => { release(); setRejected(false); cast$.remoteOpen.set(false) }
  const toggle = () => void command(status.playing ? 'pause' : 'play')
  const playLabel = t(status.playing ? 'web.pause' : 'web.play')
  const playIcon = status.playing ? 'pause' : 'play-arrow'
  if (!open) {
    if (!status.connected || picking) return null
    // Also reachable when a site, a hidden toolbar or a different service owns the screen.
    return <CastBubble device={status.device || ''} playing={status.playing} onOpen={() => cast$.remoteOpen.set(true)} onToggle={toggle} />
  }

  const video = !webOpen || webMini ? extractYouTubeCastTarget(activePageUrl) : null
  const canSend = video && video.videoId !== status.videoId && status.transport !== 'DLNA'
  const position = status.position ?? 0
  const seekStart = status.seekStart ?? 0
  const seekEnd = status.seekEnd ?? status.duration ?? 0
  const span = seekEnd - seekStart
  const rates = status.rates ?? []
  const canBoost = rates.includes(2) && (status.transport !== 'DLNA' || rates.includes(status.rate ?? 1))
  const hold = () => {
    if (holding.current) return
    holding.current = true
    setBoosting(true)
    void command('boost', 1).then(ok => {
      if (!ok) { holding.current = false; setBoosting(false) }
    })
  }
  const skip = (ms: number) => seek(Math.max(seekStart, Math.min(span > 0 ? seekEnd : Infinity, position + ms)))

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View className="flex-1 bg-white dark:bg-zinc-950" style={{ paddingTop: insets.top }}>
        <View className="flex-row items-center gap-3 px-4 py-2">
          <MaterialButton name="keyboard-arrow-down" size={30} accessibilityLabel={t('web.castMinimize')} onPress={close} />
          <View className="flex-1">
            <NouText className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{t('web.castRemote')}{status.transport ? ` · ${status.transport}` : ''}</NouText>
            <NouText className="text-lg font-bold" numberOfLines={1}>{status.device || t('web.castDisconnected')}</NouText>
          </View>
          <MaterialIcons name={status.connected ? 'cast-connected' : 'cast'} size={25} color="#818cf8" />
        </View>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 22, paddingBottom: insets.bottom + 18 }}>
          {status.connected && <>
            <View className="flex-1 items-center justify-center gap-3 py-6">
              <View className="h-20 w-20 items-center justify-center rounded-3xl bg-indigo-100 dark:bg-indigo-950">
                {boosting ? <NouText className="text-3xl font-bold text-indigo-600 dark:text-indigo-200">2×</NouText>
                  : <MaterialIcons name={status.mode === 'youtube' ? 'smart-display' : 'live-tv'} size={42} color="#818cf8" />}
              </View>
              <NouText numberOfLines={3} className="text-center text-xl font-bold">{status.title || status.videoId || t('web.castWaiting')}</NouText>
              {(status.buffering || connecting) && <View className="flex-row items-center gap-2">
                <ActivityIndicator size="small" color="#818cf8" />
                <NouText className="text-sm text-zinc-500 dark:text-zinc-400">{t('web.castBuffering')}</NouText>
              </View>}
            </View>
            {span > 0 && <View className="flex-row">
              <Slider value={position - seekStart} max={span} label={t(status.seekEnd == null ? 'web.progress' : 'web.castLiveWindow')}
                step={10000} format={clock} onCommit={ms => seek(seekStart + ms)} disabled={!status.seekable} />
            </View>}
            <View className="flex-row items-center justify-center gap-3 py-2">
              {status.mode === 'youtube' && <MaterialButton name="skip-previous" accessibilityLabel={t('web.castPrevious')} onPress={() => void command('previous')} />}
              <MaterialButton name="replay-10" size={32} accessibilityLabel={t('web.castBack')} disabled={!status.seekable}
                style={{ opacity: status.seekable ? 1 : 0.3 }} onPress={() => skip(-10000)} />
              <Pressable accessibilityRole="button" accessibilityLabel={playLabel} accessibilityHint={canBoost ? t('web.castHold') : undefined}
                onPress={toggle} delayLongPress={350} onLongPress={canBoost && status.playing ? hold : undefined} onPressOut={release}
                className={`h-20 w-20 items-center justify-center rounded-full ${boosting ? 'bg-indigo-400' : 'bg-indigo-600'} active:bg-indigo-500`}>
                <MaterialIcons name={boosting ? 'fast-forward' : playIcon} size={44} color="white" />
              </Pressable>
              <MaterialButton name="forward-10" size={32} accessibilityLabel={t('web.castForward')} disabled={!status.seekable}
                style={{ opacity: status.seekable ? 1 : 0.3 }} onPress={() => skip(10000)} />
              {status.mode === 'youtube' && <MaterialButton name="skip-next" accessibilityLabel={t('web.castNext')} onPress={() => void command('next')} />}
            </View>
            {!status.seekable && !status.buffering && <NouText className="pb-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t('web.castNoSeek')}
            </NouText>}
            {!status.buffering && (canBoost || rates.length <= 1) && <NouText className="pb-4 pt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t(canBoost ? 'web.castHold' : 'web.castNoRate')}
            </NouText>}
            {rates.length > 1 && <View className="mb-5 flex-row flex-wrap justify-center gap-1.5">
              {rates.map(speed => {
                const selected = (boosting ? 2 : status.rate) === speed
                return <Pressable key={speed} disabled={boosting} accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={() => void command('rate', speed)}
                  className={`min-w-11 items-center rounded-full px-2 py-3 ${selected ? 'bg-indigo-600' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
                  <NouText className={`text-sm font-bold ${selected ? 'text-white' : ''}`}>{speed}×</NouText>
                </Pressable>
              })}
            </View>}
            {(status.volumeSupported || status.muteSupported) && <View className="mb-2 flex-row items-center gap-2 rounded-2xl bg-zinc-100 px-3 pt-3 dark:bg-zinc-900">
              <MaterialButton name={status.muted ? 'volume-off' : 'volume-up'} accessibilityRole="button" disabled={!status.muteSupported}
                accessibilityLabel={t(status.muted ? 'web.castUnmute' : 'web.castMute')} onPress={() => void command('mute', status.muted ? 0 : 1)} />
              {status.volumeSupported && <Slider label={t('web.castVolume')} value={status.volume ?? 0} max={1} step={0.05} format={percent} onCommit={volume} />}
            </View>}
            {status.brightness != null && <View className="mb-2 flex-row items-center gap-2 rounded-2xl bg-zinc-100 px-3 pt-3 dark:bg-zinc-900">
              <View className="w-11 items-center"><MaterialIcons name="brightness-6" color="#818cf8" size={24} /></View>
              <Slider label={t('web.castBrightness')} value={status.brightness} max={1} step={0.05} format={percent} onCommit={brightness} />
            </View>}
            {status.mode === 'media' && streams.length > 1 && <View className="pt-3">
              <NouText className="pb-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400">{t('web.castQuality')}</NouText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                {streams.map(stream => {
                  const selected = status.url === stream.url
                  return <Pressable key={stream.url} accessibilityRole="button" accessibilityState={{ selected }} disabled={selected || connecting}
                    onPress={() => { release(); void castWebStream(stream, { positionMs: position, rate: status.rate, deviceId: status.deviceId }) }}
                    className={`rounded-full px-3 py-3 ${selected ? 'bg-indigo-600' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
                    <NouText className={`text-xs font-semibold ${selected ? 'text-white' : ''}`}>{stream.label || streamLabel(stream.url) || stream.title}</NouText>
                  </Pressable>
                })}
              </ScrollView>
            </View>}
            {canSend && <Pressable disabled={connecting} accessibilityRole="button"
              onPress={() => { release(); void castActiveYouTubeVideo(ui$.webview.peek(), activePageUrl, status.deviceId) }}
              className="mt-3 flex-row items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-3">
              <MaterialIcons name="cast" size={18} color="white" />
              <NouText className="text-sm font-bold text-white">{t('web.castCurrentVideo')}</NouText>
            </Pressable>}
            {rejected && <NouText accessibilityLiveRegion="polite" className="pt-2 text-center text-sm text-red-500">{t('web.castRejected')}</NouText>}
            <Pressable onPress={() => { release(); void command('disconnect').then(close) }} accessibilityRole="button"
              className="mt-4 flex-row items-center justify-center gap-2 self-center rounded-full px-5 py-3 active:bg-zinc-100 dark:active:bg-zinc-800">
              <MaterialIcons name="stop-circle" size={21} color="#e5484d" />
              <NouText className="text-sm font-semibold text-red-600 dark:text-red-400">{t('web.castDisconnect')}</NouText>
            </Pressable>
          </>}
          {!status.connected && <View className="flex-1 items-center justify-center gap-3 py-10">
            <MaterialIcons name="cast" size={44} color="#818cf8" />
            <NouText className="text-center text-base text-zinc-500 dark:text-zinc-400">
              {status.error
                ? t(castErrorKey(status.error), { device: status.device || t('web.castDevice') })
                : t('web.castDisconnected')}
            </NouText>
          </View>}
        </ScrollView>
      </View>
    </Modal>
  )
}
