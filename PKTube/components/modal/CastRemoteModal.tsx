import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Modal, PanResponder, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import PKWebModule, { type CastStatus } from '@/modules/pk-web'
import type { CastVoice } from '@/content/cast-audio'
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

// Cast has its own palette, including text and icons. Neither NativeWind's system
// scheme nor a previously saved light app theme should light up the TV remote.
const black = {
  background: '#000000', key: '#1b1c22', pressed: '#33343f', track: '#40414d',
  text: '#fafaff', secondary: '#b5b6c6', accent: '#a7adff', active: '#5952d9', danger: '#ff858b', stop: '#2b1418',
}
const white = {
  background: '#ffffff', key: '#efeff5', pressed: '#dcdde9', track: '#d2d3df',
  text: '#13141c', secondary: '#515365', accent: '#5249c8', active: '#5546cb', danger: '#b42334', stop: '#ffedf0',
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  key: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, paddingHorizontal: 6 },
  keyText: { fontWeight: '700', fontSize: 17, textAlign: 'center', fontVariant: ['tabular-nums'] },
  note: { fontSize: 14, lineHeight: 19, textAlign: 'center' },
  label: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})

type Palette = typeof black
type KeyProps = {
  colors: Palette
  label: string
  icon?: React.ComponentProps<typeof MaterialIcons>['name']
  text?: string
  size?: number
  width?: number
  height?: number
  columns?: number
  selected?: boolean
  disabled?: boolean
  stop?: boolean
  onPress: () => void
}

function RemoteKey({ colors, label, icon, text, size = 30, width, height, columns, selected, disabled, stop, onPress }: KeyProps) {
  const color = selected ? 'white' : stop ? colors.danger : colors.text
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }}
      disabled={disabled} onPress={onPress}
      android_ripple={{ color: selected ? '#ffffff40' : colors.pressed }}
      style={[styles.key, {
        width, minHeight: height ?? 54, flexGrow: width ? 0 : 1,
        flexBasis: columns === 2 ? '46%' : columns === 3 ? '30%' : width ?? 0,
        opacity: disabled ? 0.35 : 1,
        backgroundColor: selected ? colors.active : stop ? colors.stop : colors.key,
      }]}>
      {icon && <MaterialIcons name={icon} size={size} color={color} />}
      {text && <Text numberOfLines={2} style={[styles.keyText, { color, flexShrink: 1 }]}>{text}</Text>}
    </Pressable>
  )
}

// Track the finger locally. A slider release is one remote command, not a queue of
// network requests that continue changing the TV after the user lets go.
function Slider({ colors, label, value, max, step, format, onCommit, disabled = false }: {
  colors: Palette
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
  const pan = useMemo(() => {
    const at = (x: number) => Math.round(Math.min(1, Math.max(0, x / Math.max(1, width))) * max * 100) / 100
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onPanResponderGrant: e => setPreview(at(e.nativeEvent.locationX)),
      onPanResponderMove: e => setPreview(at(e.nativeEvent.locationX)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: e => {
        setPreview(null)
        onCommit(at(e.nativeEvent.locationX))
      },
      onPanResponderTerminate: () => setPreview(null),
    })
  }, [width, max, disabled, onCommit])
  return (
    <View className="flex-1">
      <View style={[styles.row, { justifyContent: 'space-between', gap: 4, flexWrap: 'wrap' }]}>
        <Text style={[styles.label, { color: colors.secondary }]}>{label}</Text>
        <Text style={[styles.label, { color: colors.text }]}>
          {format(current)}{format === clock ? ` / ${format(max)}` : ''}
        </Text>
      </View>
      <View {...pan.panHandlers} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole={disabled ? 'progressbar' : 'adjustable'} accessibilityLabel={label}
        accessibilityValue={{ text: format(current) }}
        accessibilityActions={disabled ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => onCommit(Math.max(0, Math.min(max, current + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
        style={{ height: 44, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 8, borderRadius: 4, backgroundColor: colors.track }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.accent, width: `${ratio * 100}%` }} />
        </View>
        {!disabled && <View pointerEvents="none" style={{ position: 'absolute', width: 22, height: 22, borderRadius: 11,
          backgroundColor: colors.accent, left: Math.max(0, width - 22) * ratio }} />}
      </View>
    </View>
  )
}

const percent = (level: number) => `${Math.round(level * 100)} %`

function Level({ colors, label, value, sound, onChange }: {
  colors: Palette; label: string; value: number; sound?: boolean; onChange: (level: number) => void
}) {
  return (
    <View style={styles.row}>
      <RemoteKey colors={colors} label={t(sound ? 'web.castQuieter' : 'web.castDimmer')}
        width={58} height={62} icon={sound ? 'volume-down' : 'brightness-low'} onPress={() => onChange(Math.max(0, value - 0.05))} />
      <Slider colors={colors} label={label} value={value} max={1} step={0.05} format={percent} onCommit={onChange} />
      <RemoteKey colors={colors} label={t(sound ? 'web.castLouder' : 'web.castBrighter')}
        width={58} height={62} icon={sound ? 'volume-up' : 'brightness-high'} onPress={() => onChange(Math.min(1, value + 0.05))} />
    </View>
  )
}

function voiceLabel(voice: CastVoice) {
  const name = voice.name.replace(/\s*[-–·(]?\s*(originale?|auto-dubbed|doublage automatique)\)?$/i, '').trim() || voice.name
  return voice.autoDubbed ? `${name} · ${t('web.castAutoDub')}` : voice.original ? `${name} · ${t('web.castOriginal')}` : name
}

function TrackPicker({ status, colors, subtitles = false }: { status: CastStatus; colors: Palette; subtitles?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const source = status.mode === 'youtube' ? status.videoId : status.url
  const tracks = subtitles ? status.subtitleTracks : status.audioTracks
  const active = subtitles ? status.subtitleTrackId : status.audioTrackId
  const requested = subtitles ? status.requestedSubtitleId : status.requestedAudioId
  const label = (track: { id: string; name: string }) =>
    !subtitles && status.mode === 'youtube' ? voiceLabel(track as CastVoice) : track.name
  const name = (id?: string) => {
    if (subtitles && id === '') return t('web.castSubtitlesOff')
    const track = tracks?.find(item => item.id === id)
    return track && label(track)
  }
  const choose = async (id: string) => {
    if (!source || sending) return
    setSending(true)
    const ok = await PKWebModule.castTrack(source, subtitles ? 'subtitles' : 'audio', id).catch(() => false)
    await refreshCastStatus()
    setFailed(!ok)
    setSending(false)
    if (ok) setExpanded(false)
  }
  const title = t(subtitles ? 'web.castSubtitles' : 'web.castVoice')
  const current = name(active)
  const pending = name(requested)
  return (
    <View style={{ gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
        style={[styles.row, { backgroundColor: colors.key, borderRadius: 18, minHeight: 54, paddingHorizontal: 14 }]}>
        <MaterialIcons name={subtitles ? 'closed-caption' : 'record-voice-over'} size={25} color={colors.accent} />
        <Text style={[styles.label, { flex: 1, color: colors.text }]}>{title}</Text>
        {!!current && <Text numberOfLines={2} style={[styles.label, { flexShrink: 1, maxWidth: '50%', color: colors.accent }]}>{current}</Text>}
        {sending ? <ActivityIndicator color={colors.accent} /> :
          <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={28} color={colors.text} />}
      </Pressable>
      {(failed || !!pending) && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: failed ? colors.danger : colors.secondary }]}>
        {failed ? t('web.castTrackFailed') : t('web.castTrackRequested', { track: pending })}
      </Text>}
      {expanded && <>
        {subtitles && (!!tracks?.length || status.mode === 'youtube') &&
          <RemoteKey colors={colors} label={t('web.castSubtitlesOff')} text={t('web.castSubtitlesOff')}
            icon="subtitles-off" selected={active === ''} disabled={sending} onPress={() => void choose('')} />}
        {tracks?.length ? <ScrollView nestedScrollEnabled style={{ maxHeight: 284 }} contentContainerStyle={styles.grid}>
          {tracks.map(track => {
            const text = label(track)
            return <RemoteKey key={track.id} colors={colors} label={text} text={text} columns={2} height={66}
              selected={track.id === active} disabled={sending} onPress={() => void choose(track.id)} />
          })}
        </ScrollView> : <Text style={[styles.note, { color: colors.secondary }]}>
          {t(subtitles ? 'web.castNoSubtitles' : 'web.castNoAudio')}
        </Text>}
      </>}
    </View>
  )
}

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
  const light = useValue(settings$.castRemoteLight) === true
  const colors = light ? white : black
  const { width } = useWindowDimensions()
  const [pictureHelp, setPictureHelp] = useState(false)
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
  const [seeking, setSeeking] = useState<number | null>(null)
  const seekRequest = useRef(0)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')

  const command = useCallback(async (action: string, value = 0) => {
    const ok = await PKWebModule.castControl(action, value).catch(() => false)
    setRejected(!ok)
    await refreshCastStatus()
    return ok
  }, [])
  const seek = useCallback((ms: number) => {
    const id = ++seekRequest.current
    setSeeking(ms)
    void command('seek', ms).then(() => { if (id === seekRequest.current) setSeeking(null) })
  }, [command])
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
      if (live) timer = setTimeout(tick, open ? 450 : 3000)
    }
    let timer = setTimeout(tick, open ? 0 : 3000)
    return () => { live = false; clearTimeout(timer) }
  }, [supported, foreground, status.connected, open, connecting])

  useEffect(() => {
    if (!open || !status.connected) release()
  }, [open, status.connected, release])

  if (!supported) return null
  const close = () => { release(); setRejected(false); setPictureHelp(false); cast$.remoteOpen.set(false) }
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
  const position = seeking ?? status.position ?? 0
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

  const pkTv = status.transport === 'PKTube TV'
  const levels = status.zoomLevels ?? []
  const videoQualities = status.videoQualities ?? []
  const canPickQuality = status.videoQuality !== undefined && videoQualities.length > 0
  const primarySize = Math.min(132, Math.round((width - insets.left - insets.right - 50) * 0.38))
  const muteLabel = t(status.muted ? 'web.castUnmute' : 'web.castMute')
  const note = [styles.note, { color: colors.secondary }]
  const side = Math.max(16, insets.left, insets.right)
  return (
    <Modal visible animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent
      backdropColor={colors.background}>
      <StatusBar barStyle={light ? 'dark-content' : 'light-content'} />
      <View style={{ flex: 1, paddingTop: insets.top, paddingHorizontal: side, backgroundColor: colors.background }}>
        <View style={[styles.row, { paddingVertical: 8, width: '100%', maxWidth: 570, alignSelf: 'center' }]}>
          <RemoteKey colors={colors} width={54} icon="keyboard-arrow-down" size={36} label={t('web.castMinimize')} onPress={close} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.secondary, fontSize: 13, fontWeight: '600' }}>
              {t('web.castRemote')}{status.transport ? ` · ${status.transport}` : ''}
            </Text>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 19, fontWeight: '700' }}>
              {status.device || t('web.castDisconnected')}
            </Text>
          </View>
          <RemoteKey colors={colors} label={t(light ? 'settings.theme.dark' : 'settings.theme.light')} width={54}
            icon={light ? 'dark-mode' : 'light-mode'} size={25} onPress={() => settings$.castRemoteLight.set(!light)} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{
          paddingTop: 8, paddingBottom: insets.bottom + 16, alignSelf: 'center', width: '100%', maxWidth: 570, gap: 14,
        }}>
          {status.connected ? <>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 23, lineHeight: 28 }} numberOfLines={2}>
              {status.title || status.videoId || t('web.castWaiting')}
            </Text>
            {rejected && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.danger }]}>{t('web.castRejected')}</Text>}
            {span > 0 && <View style={{ flexDirection: 'row', marginBottom: -8 }}>
              <Slider colors={colors} value={position - seekStart} max={span}
                label={t(seeking != null || status.seekPending ? 'web.castSeeking' : status.seekEnd == null ? 'web.progress' : 'web.castLiveWindow')}
                step={10000} format={clock} onCommit={ms => seek(seekStart + ms)} disabled={!status.seekable} />
            </View>}
            <View style={styles.row}>
              <RemoteKey colors={colors} icon="replay-10" size={44} height={primarySize * 0.78}
                label={t('web.castBack')} disabled={!status.seekable} onPress={() => skip(-10000)} />
              <Pressable accessibilityRole="button" accessibilityLabel={playLabel} accessibilityHint={canBoost ? t('web.castHold') : undefined}
                onPress={toggle} delayLongPress={350} onLongPress={canBoost && status.playing ? hold : undefined} onPressOut={release}
                android_ripple={{ color: '#ffffff40' }}
                style={{
                  height: primarySize, width: primarySize, borderRadius: primarySize / 2, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: colors.active, overflow: 'hidden',
                }}>
                {/* Keep the touch on the same native view when the icon changes to 2×. */}
                <View pointerEvents="none">
                  {boosting && status.rate === 2 && !status.ratePending ? <Text style={{ color: 'white', fontSize: 38, fontWeight: '800' }}>2×</Text>
                    : status.buffering || connecting || (boosting && !status.rateUnconfirmed) ? <ActivityIndicator size="large" color="white" accessibilityLabel={t('web.castBuffering')} />
                    : <MaterialIcons name={playIcon} size={primarySize * 0.57} color="white" />}
                </View>
              </Pressable>
              <RemoteKey colors={colors} icon="forward-10" size={44} height={primarySize * 0.78}
                label={t('web.castForward')} disabled={!status.seekable} onPress={() => skip(10000)} />
            </View>
            {(status.muteSupported || status.mode === 'youtube') && <View style={styles.row}>
              {status.mode === 'youtube' && <RemoteKey colors={colors} icon="skip-previous" label={t('web.castPrevious')} onPress={() => void command('previous')} />}
              {status.muteSupported && <RemoteKey colors={colors} icon={status.muted ? 'volume-off' : 'volume-mute'}
                label={muteLabel} selected={status.muted} text={muteLabel} size={24}
                onPress={() => void command('mute', status.muted ? 0 : 1)} />}
              {status.mode === 'youtube' && <RemoteKey colors={colors} icon="skip-next" label={t('web.castNext')} onPress={() => void command('next')} />}
            </View>}
            {status.volumeSupported && <Level colors={colors} sound label={t(status.playerVolume ? 'web.castPlayerVolume' : 'web.castVolume')} value={status.volume ?? 0} onChange={volume} />}
            {status.volumeLocked && <Text style={note}>{t('web.castVolumeLocked')}</Text>}
            {status.volumePending && <Text accessibilityLiveRegion="polite" style={note}>{t('web.castCheckingRate')}</Text>}
            <React.Fragment key={status.videoId || status.url}>
              <TrackPicker status={status} colors={colors} />
              <TrackPicker status={status} colors={colors} subtitles />
            </React.Fragment>
            {!status.seekable && !status.buffering && <Text style={note}>{t('web.castNoSeek')}</Text>}
            {rates.length > 1 ? <View style={{ gap: 8 }}>
              <View style={[styles.row, { flexWrap: 'wrap', justifyContent: 'space-between', gap: 2 }]}>
                <Text style={[styles.label, { color: colors.text }]}>{t('web.castSpeed')}</Text>
                {status.ratePending ? <Text style={note}>{t('web.castCheckingRate')}</Text>
                  : canBoost && <Text style={note}>{t('web.castHold')}</Text>}
              </View>
              {status.rateUnconfirmed && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.danger }]}>
                {t('web.castRateUnconfirmed')}
              </Text>}
              <View style={styles.grid}>
                {rates.map(speed => <RemoteKey key={speed} colors={colors} columns={3} disabled={boosting}
                  selected={status.rate === speed} label={`${speed}×`} text={`${speed}×`}
                  onPress={() => void command('rate', speed)} />)}
              </View>
            </View> : !status.buffering && <Text style={note}>{t('web.castNoRate')}</Text>}
            {canPickQuality && <View style={{ gap: 8 }}>
              <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }]}>
                <Text style={[styles.label, { color: colors.text }]}>{t('web.castResolution')}</Text>
                <Text style={note}>
                  {[status.videoHeight ? t('web.castResolutionActual', { height: status.videoHeight }) : '',
                    status.bufferAheadMs != null ? t('web.castBufferAhead', { seconds: Math.max(0, Math.round(status.bufferAheadMs / 1000)) }) : ''
                  ].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={styles.grid}>
                <RemoteKey colors={colors} columns={3} label={t('web.castResolutionAuto')} text={t('web.castResolutionAuto')}
                  selected={status.videoQuality === 0} onPress={() => void command('quality', 0)} />
                {videoQualities.map(height => <RemoteKey key={height} colors={colors} columns={3}
                  label={`${height}p`} text={`${height}p`} selected={status.videoQuality === height}
                  onPress={() => void command('quality', height)} />)}
              </View>
              <Text style={note}>{t('web.castResolutionHint')}</Text>
            </View>}
            {status.brightness != null && <Level colors={colors} label={t(pkTv ? 'web.castImageBrightness' : 'web.castBrightness')}
              value={status.brightness} onChange={brightness} />}
            {levels.length > 0 && <View style={{ gap: 8 }}>
              <Text style={[styles.label, { color: colors.text }]}>{t('web.castPicture')}</Text>
              <View style={styles.grid}>
                {levels.map(value => {
                  const label = value === -1 ? t('web.castFullWidth') : value === -2 ? t('web.castFullHeight')
                    : pkTv && value === 0 ? t('web.castFit') : pkTv && value === 100 ? t('web.castFill') : `${value} %`
                  return <RemoteKey key={value} colors={colors} label={label} text={label} columns={pkTv || value < 0 ? 2 : 3}
                    selected={value === status.zoom} onPress={() => void command('zoom', value)} />
                })}
              </View>
              {pkTv && <View style={{ flexDirection: 'row' }}>
                <Slider colors={colors} label={t('web.castPictureFine')} step={5} value={status.zoomProgress ?? 0} max={100}
                  format={value => `${Math.round(value)} %`} onCommit={value => void command('zoom', Math.round(value))} />
              </View>}
            </View>}
            {status.mode === 'media' && streams.length > 1 && <View style={{ gap: 8 }}>
              <Text style={[styles.label, { color: colors.text }]}>{t('web.castQuality')}</Text>
              <View style={styles.grid}>
                {streams.map((stream, index) => {
                  const selected = status.url === stream.url
                  const label = stream.label || streamLabel(stream.url) || `${index + 1}`
                  return <RemoteKey key={stream.url} colors={colors} columns={2} label={label} text={label} selected={selected}
                    disabled={connecting} onPress={() => {
                      if (selected) return
                      release()
                      void castWebStream(stream, { positionMs: position, rate: status.rate, deviceId: status.deviceId })
                    }} />
                })}
              </View>
            </View>}
            {canSend && <View style={styles.row}>
              <RemoteKey colors={colors} label={t('web.castCurrentVideo')} disabled={connecting} text={t('web.castCurrentVideo')} icon="cast"
                onPress={() => { release(); void castActiveYouTubeVideo(ui$.webview.peek(), activePageUrl, status.deviceId) }} />
            </View>}
            {!pkTv && (!levels.length || status.brightness == null) && <Pressable accessibilityRole="button"
              accessibilityState={{ expanded: pictureHelp }} onPress={() => setPictureHelp(!pictureHelp)} style={{ paddingVertical: 12, gap: 10 }}>
              <Text style={[styles.note, { color: colors.accent }]}>{t('web.castPictureHelp')}</Text>
              {pictureHelp && <Text style={note}>{t('web.castPictureHint')}</Text>}
            </Pressable>}
            <View style={styles.row}>
              <RemoteKey colors={colors} stop label={t('web.castDisconnect')} text={t('web.castDisconnect')} icon="stop-circle"
                onPress={() => { release(); void command('disconnect').then(close) }} />
            </View>
          </> : <Text style={note}>{status.error
            ? t(castErrorKey(status.error), { device: status.device || t('web.castDevice') })
            : t('web.castDisconnected')}</Text>}
        </ScrollView>
      </View>
    </Modal>
  )
}
