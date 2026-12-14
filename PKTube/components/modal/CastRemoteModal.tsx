import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Modal, PanResponder, Pressable, ScrollView, View, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import PKWebModule from '@/modules/pk-web'
import { cast$, refreshCastStatus } from '@/states/cast'
import { ui$ } from '@/states/ui'
import { castActiveYouTubeVideo, castWebStream } from '@/lib/web'
import { castErrorKey } from '@/lib/cast'
import { streamLabel } from '@/lib/web-streams'
import { useActivePageUrl } from '@/lib/hooks/useActivePageUrl'
import { extractYouTubeCastTarget } from '@/lib/youtube-cast'
import { MaterialButton } from '../button/IconButtons'
import { NouText } from '../NouText'

const clock = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`
}

const streamKind = (url: string) => {
  const path = url.split(/[?#]/)[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'HLS'
  if (path.endsWith('.mpd')) return 'DASH'
  return path.match(/\.([a-z0-9]{2,5})$/)?.[1].toUpperCase() ?? 'URL'
}

function CastSeekBar({
  current,
  duration,
  onScrub,
}: {
  current: number
  duration: number
  onScrub: (value: number, committed: boolean) => void
}) {
  const [width, setWidth] = useState(0)
  const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0
  const metrics = useRef({ width: 0, duration: 0, onScrub })
  useEffect(() => {
    metrics.current = { width, duration, onScrub }
  })
  const seek = (x: number, committed: boolean) => {
    const { width: bar, duration: total, onScrub: notify } = metrics.current
    if (bar <= 0 || total <= 0) return
    notify(Math.min(total, Math.max(0, (x / bar) * total)), committed)
  }
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => seek(event.nativeEvent.locationX, false),
      onPanResponderMove: (event) => seek(event.nativeEvent.locationX, false),
      onPanResponderRelease: (event) => seek(event.nativeEvent.locationX, true),
      onPanResponderTerminate: (event) => seek(event.nativeEvent.locationX, true),
    }),
  ).current
  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, height: 28, justifyContent: 'center' }}
      accessibilityRole="adjustable"
      accessibilityLabel={t('web.progress')}
      accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(current) }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: '#ffffff26' }}>
        <View
          style={{
            position: 'absolute',
            height: 4,
            borderRadius: 2,
            backgroundColor: '#818cf8',
            width: `${ratio * 100}%`,
          }}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          left: Math.max(0, ratio * width - 7),
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: 'white',
        }}
      />
    </View>
  )
}

function CastVolumeSlider({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (value: number) => void
  label: string
}) {
  const [width, setWidth] = useState(0)
  const ratio = Math.min(1, Math.max(0, value))
  const metrics = useRef({ width: 0, onChange })
  useEffect(() => {
    metrics.current = { width, onChange }
  })
  const move = (x: number) => {
    const { width: bar, onChange: notify } = metrics.current
    if (bar <= 0) return
    notify(Math.min(1, Math.max(0, x / bar)))
  }
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => move(event.nativeEvent.locationX),
      onPanResponderMove: (event) => move(event.nativeEvent.locationX),
    }),
  ).current
  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, height: 32, justifyContent: 'center' }}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: '#ffffff40' }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: '#818cf8', width: `${ratio * 100}%` }} />
      </View>
      <View
        style={{
          position: 'absolute',
          left: Math.max(0, ratio * width - 7),
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: 'white',
        }}
      />
    </View>
  )
}

export function CastRemoteModal() {
  const castSupported = PKWebModule.castSupported === true
  const status = useValue(cast$.status)
  const open = useValue(cast$.remoteOpen)
  const waitingFor = useValue(cast$.waitingFor)
  const streams = useValue(cast$.streams)
  const webOpen = useValue(ui$.webOpen)
  const webMini = useValue(ui$.webMini)
  const activePageUrl = useActivePageUrl()
  const insets = useSafeAreaInsets()
  const scheme = useColorScheme()
  const [scrub, setScrub] = useState<number | null>(null)
  const [volume, setVolume] = useState<number | null>(null)

  const shouldPoll = castSupported && (Boolean(status.connected) || open || Boolean(waitingFor))

  // Check once on launch and whenever the app comes back to the foreground so a
  // resumed Cast session is picked up even before opening the remote.
  useEffect(() => {
    if (!castSupported) return
    void refreshCastStatus()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshCastStatus()
    })
    return () => sub.remove()
  }, [castSupported])

  useEffect(() => {
    if (!shouldPoll) return
    void refreshCastStatus()
    const timer = setInterval(() => {
      void refreshCastStatus()
    }, 1500)
    return () => clearInterval(timer)
  }, [shouldPoll])

  useEffect(() => {
    if (open) {
      setVolume(null)
      setScrub(null)
    }
  }, [open])

  if (!castSupported) return null

  const viewingYouTube = !(webOpen && !webMini)
  const currentYouTubeTarget = viewingYouTube ? extractYouTubeCastTarget(activePageUrl) : null
  const canCastCurrentYouTube = Boolean(
    status.connected &&
    currentYouTubeTarget &&
    (status.mode !== 'youtube' || status.videoId !== currentYouTubeTarget.videoId),
  )

  const close = () => cast$.remoteOpen.set(false)

  return (
    <Modal visible={open} animationType="slide" onRequestClose={close}>
      <View className="flex-1 bg-white dark:bg-zinc-900" style={{ paddingTop: insets.top }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingBottom: insets.bottom + 24 }}>
          <View className="flex-row items-center">
            <NouText className="flex-1 text-lg font-bold">{t('web.castRemote')}</NouText>
            <MaterialButton name="close" accessibilityLabel={t('web.close')} onPress={close} />
          </View>
          {!!status.device && (
            <NouText className="text-xs text-zinc-500">{status.device}</NouText>
          )}
          <View className="my-8 items-center justify-center">
            <View className="mb-5 h-32 w-32 items-center justify-center rounded-3xl bg-indigo-100 dark:bg-indigo-950">
              <MaterialIcons name="cast" size={56} color="#818cf8" />
            </View>
            <NouText numberOfLines={3} className="text-center text-xl font-bold">{status.title || t('web.castWaiting')}</NouText>
          </View>
          {status.connected && status.buffering && (
            <View className="flex-row items-center gap-2 pb-2">
              <ActivityIndicator size="small" color="#818cf8" />
              <NouText className="text-xs text-zinc-500">{t('web.castBuffering')}</NouText>
            </View>
          )}
          {!status.connected && <NouText>{t('web.castDisconnected')}</NouText>}
          {!!status.error && (
            <NouText className="pb-2 text-xs text-red-500">
              {t(castErrorKey(status.error), { device: status.device })}
            </NouText>
          )}
          {canCastCurrentYouTube && (
            <Pressable
              onPress={() => {
                // The video goes to the device already in use.
                void castActiveYouTubeVideo(ui$.webview.peek(), activePageUrl, status.deviceId)
              }}
              accessibilityRole="button"
              accessibilityLabel={t('web.castCurrentVideo')}
              className="mb-3 flex-row items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 active:bg-indigo-700"
            >
              <MaterialIcons name="cast" size={18} color="white" />
              <NouText className="text-sm font-semibold text-white">{t('web.castCurrentVideo')}</NouText>
            </Pressable>
          )}
          {status.connected && (
            <>
              {!!status.duration && (
                <NouText className="text-center">
                  {clock(scrub ?? (status.position || 0) / 1000)} / {clock((status.duration || 0) / 1000)}
                </NouText>
              )}
              {status.seekable && !!status.duration && (
                <View className="my-2 flex-row rounded-lg bg-zinc-800 px-3">
                  <CastSeekBar
                    current={scrub ?? (status.position || 0) / 1000}
                    duration={status.duration / 1000}
                    onScrub={(value, committed) => {
                      setScrub(committed ? null : value)
                      if (committed) void PKWebModule.castControl('seek', value * 1000)
                    }}
                  />
                </View>
              )}
              <View className="flex-row items-center justify-center">
                <MaterialButton
                  name="replay-10"
                  accessibilityLabel={t('web.castBack')}
                  disabled={!status.loaded || !status.seekable}
                  onPress={() => void PKWebModule.castControl('seek', Math.max(0, (status.position || 0) - 10000))}
                />
                <MaterialButton
                  name={status.playing ? 'pause' : 'play-arrow'}
                  accessibilityLabel={status.playing ? t('menus.pause', 'Pause') : t('menus.play', 'Play')}
                  disabled={!status.loaded}
                  onPress={() => {
                    void PKWebModule.castControl(status.playing ? 'pause' : 'play', 0)
                      .then(() => refreshCastStatus())
                  }}
                />
                <MaterialButton
                  name="forward-10"
                  accessibilityLabel={t('web.castForward')}
                  disabled={!status.loaded || !status.seekable}
                  onPress={() => void PKWebModule.castControl('seek', (status.position || 0) + 10000)}
                />
              </View>
              {!status.rateSupported && (
                <NouText className="pt-2 text-center text-xs text-zinc-500">{t('web.castNoRate')}</NouText>
              )}
              {status.rateSupported && (
                <View className="flex-row flex-wrap justify-center gap-2 py-2">
                  {[0.5, 1, 1.25, 1.5, 2].map((speed) => (
                    <Pressable
                      key={speed}
                      accessibilityRole="button"
                      accessibilityState={{ selected: status.rate === speed }}
                      onPress={() => void PKWebModule.castControl('rate', speed)}
                      className={`rounded-full px-3 py-2 ${status.rate === speed ? 'bg-indigo-600' : 'bg-zinc-500'}`}
                    >
                      <NouText className="text-white">{speed}×</NouText>
                    </Pressable>
                  ))}
                </View>
              )}
              {status.mode !== 'youtube' && streams.length > 1 && (
                <View className="pt-2">
                  <NouText className="pb-1 text-xs font-semibold text-zinc-500">{t('web.castQuality')}</NouText>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                    {streams.map((video) => {
                      const active = status.url === video.url
                      return (
                        <Pressable
                          key={video.url}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            void castWebStream(video, {
                              positionMs: status.position || 0,
                              rate: status.rate || 1,
                              deviceId: status.deviceId,
                            })
                          }}
                          className={`rounded-full px-3 py-2 ${active ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                        >
                          <NouText className={`text-xs font-semibold ${active ? 'text-white' : ''}`}>
                            {video.label || streamLabel(video.url) || streamKind(video.url)}
                          </NouText>
                        </Pressable>
                      )
                    })}
                  </ScrollView>
                </View>
              )}
            </>
          )}
          {status.connected && (status.volumeSupported || status.muteSupported) && (
            <View className="mt-2 flex-row items-center gap-2 rounded-lg bg-zinc-100 px-3 py-1 dark:bg-zinc-800">
              <Pressable
                onPress={() => {
                  void PKWebModule.castControl('mute', status.muted ? 0 : 1)
                    .then(() => refreshCastStatus())
                }}
                disabled={!status.muteSupported}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t(status.muted ? 'web.castUnmute' : 'web.castMute')}
              >
                <MaterialIcons
                  name={status.muted ? 'volume-off' : 'volume-up'}
                  size={20}
                  color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'}
                />
              </Pressable>
              {status.volumeSupported && (
                <CastVolumeSlider
                  value={volume ?? status.volume ?? 1}
                  onChange={(value) => {
                    setVolume(value)
                    void PKWebModule.castControl('volume', value)
                  }}
                  label={t('web.castVolume')}
                />
              )}
              <NouText className="w-9 text-right text-xs text-zinc-500">
                {Math.round((volume ?? status.volume ?? 1) * 100)} %
              </NouText>
            </View>
          )}
          {status.connected && (
            <View className="mt-3 flex-row items-center justify-center">
              <Pressable
                onPress={() => {
                  void PKWebModule.castControl('disconnect', 0).then(() => refreshCastStatus())
                  close()
                }}
                accessibilityRole="button"
                accessibilityLabel={t('web.castDisconnect')}
                className="flex-row items-center gap-2 rounded-full bg-zinc-200 px-4 py-2 active:bg-zinc-300 dark:bg-zinc-800 dark:active:bg-zinc-700"
              >
                <MaterialIcons name="cast" size={18} color={scheme === 'dark' ? '#e4e4e7' : '#3f3f46'} />
                <NouText className="text-sm">{t('web.castDisconnect')}</NouText>
              </Pressable>
            </View>
          )}
          {status.connected && status.loaded && status.mode !== 'youtube' && (
            <NouText className="pt-2 text-xs text-zinc-500">{t('web.castRemoteLimits')}</NouText>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}
