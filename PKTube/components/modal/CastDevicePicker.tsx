import { useEffect, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from 'i18next'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import PKWebModule from '@/modules/pk-web'
import { cast$ } from '@/states/cast'
import { castErrorKey, castPendingTo } from '@/lib/cast'
import { claimPlayback } from '@/lib/playback-coordinator'
import { MaterialButton } from '../button/IconButtons'
import { NouText } from '../NouText'

export function CastDevicePicker() {
  const open = useValue(cast$.pickerOpen)
  return open && PKWebModule.castSupported === true ? <DeviceList /> : null
}

function DeviceList() {
  const devices = useValue(cast$.devices)
  const pending = useValue(cast$.pending)
  const connecting = useValue(cast$.connecting)
  const insets = useSafeAreaInsets()
  const [scan, setScan] = useState(0)
  const [method, setMethod] = useState<'code' | 'ip' | null>(null)
  const [input, setInput] = useState('')
  const [failure, setFailure] = useState('')
  const [deviceName, setDeviceName] = useState('')

  useEffect(() => {
    let live = true
    const refresh = async () => {
      try {
        const list = await PKWebModule.castDevices()
        if (live) cast$.devices.set(list)
      } catch {
        if (live) setFailure('connect')
      }
    }
    cast$.devices.set([])
    void PKWebModule.castScan(true).then(refresh).catch(() => setFailure('connect'))
    const timer = setInterval(refresh, 1200)
    return () => {
      live = false
      clearInterval(timer)
      void PKWebModule.castScan(false)
    }
  }, [scan])

  if (!pending) return null

  const close = () => {
    cast$.pending.set(null)
    cast$.pickerOpen.set(false)
  }
  const choose = async (id: string, name: string) => {
    setDeviceName(name)
    setFailure('')
    const result = await castPendingTo(id)
    if (!result.started) setFailure(result.error || result.reason)
  }
  const youtube = pending.kind === 'youtube'
  const visible = devices.filter((device) => device.cast || (youtube ? device.dial : device.dlna))
  const toggle = (choice: 'code' | 'ip') => {
    setMethod(method === choice ? null : choice)
    setInput('')
    setFailure('')
  }
  const digits = input.replace(/[\s-]/g, '')
  const ready = method === 'code' ? /^\d{12}$/.test(digits) : /^\d{1,3}(?:\.\d{1,3}){3}(:\d{1,5})?$/.test(input.trim())
  const submit = () => {
    if (!ready || connecting) return
    if (method === 'code') void choose(`code:${digits}`, 'YouTube TV')
    else void choose(`ip:${input.trim()}`, input.trim())
  }
  const openWvc = async () => {
    if (pending.kind !== 'stream') return
    const { url, title, referer, userAgent } = pending
    const opened = await PKWebModule.openWebVideoCaster(url, title, referer ?? '', userAgent ?? '').catch(() => false)
    if (!opened) { setFailure('wvc'); return }
    claimPlayback({ kind: 'cast', id: url })
    close()
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => { if (!connecting) close() }}>
      <KeyboardAvoidingView behavior="height" className="flex-1 justify-end bg-black/50">
        <View className="max-h-[92%] rounded-t-3xl bg-white px-5 pt-4 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 12 }}>
          <View className="flex-row items-center">
            <NouText className="flex-1 text-lg font-bold">{t('web.castDevices')}</NouText>
            <MaterialButton name="refresh" disabled={connecting} accessibilityLabel={t('web.castRefresh')} onPress={() => { setFailure(''); setScan(n => n + 1) }} />
            <MaterialButton name="close" accessibilityLabel={t('web.close')} onPress={close} />
          </View>
          {connecting ? (
            <View className="items-center gap-4 py-10">
              <ActivityIndicator size="large" color="#6366f1" />
              <NouText>{t('web.castStartedOn', { device: deviceName })}</NouText>
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
              <NouText className="pb-2 text-sm text-zinc-500 dark:text-zinc-400">
                {t(youtube ? 'web.castPickerHintYouTube' : 'web.castPickerHintStream')}
              </NouText>
              {visible.length === 0 && (
                <View className="flex-row items-center gap-3 py-5">
                  <ActivityIndicator color="#6366f1" />
                  <NouText className="flex-1 text-sm">{t('web.castNoDevices')}</NouText>
                </View>
              )}
              {visible.map((device) => (
                <Pressable key={device.id} accessibilityRole="button" accessibilityLabel={device.name}
                  onPress={() => void choose(device.id, device.name)}
                  className="flex-row items-center gap-3 border-b border-zinc-200 py-3 active:opacity-60 dark:border-zinc-800">
                  <MaterialIcons name={device.cast ? 'cast' : 'tv'} size={24} color="#818cf8" />
                  <View className="flex-1">
                    <NouText className="font-semibold">{device.name}</NouText>
                    <NouText className="text-xs text-zinc-500 dark:text-zinc-400">
                      {[device.manufacturer, device.model].filter(Boolean).join(' · ') || device.id.replace(/^lan:/, '')}
                    </NouText>
                  </View>
                  <NouText className="text-xs text-indigo-600 dark:text-indigo-300">
                    {[device.cast && 'Cast', youtube && device.dial && 'DIAL', !youtube && device.dlna && 'DLNA'].filter(Boolean).join(' / ')}
                  </NouText>
                </Pressable>
              ))}
              <NouText className="py-3 text-xs text-zinc-500 dark:text-zinc-400">{t('web.castPickerHint')}</NouText>
              <View className="flex-row flex-wrap gap-2">
                {youtube && <Pressable accessibilityRole="button" accessibilityState={{ expanded: method === 'code' }} onPress={() => toggle('code')}
                  className="flex-row items-center gap-2 rounded-full bg-indigo-100 px-4 py-3 dark:bg-indigo-950">
                  <MaterialIcons name="pin" size={18} color="#818cf8" />
                  <NouText className="font-semibold">{t('web.castCode')}</NouText>
                </Pressable>}
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: method === 'ip' }} onPress={() => toggle('ip')}
                  className="flex-row items-center gap-2 rounded-full bg-zinc-100 px-4 py-3 dark:bg-zinc-800">
                  <MaterialIcons name="router" size={18} color="#818cf8" />
                  <NouText className="font-semibold">{t('web.castIp')}</NouText>
                </Pressable>
              </View>
              {method && (
                <View className="gap-2 pt-3">
                  <NouText className="text-sm">{t(method === 'code' ? 'web.castCodeHint' : 'web.castIpHint')}</NouText>
                  <View className="flex-row items-center gap-2">
                    <TextInput autoFocus key={method} value={input} onChangeText={setInput} returnKeyType="go" onSubmitEditing={submit}
                      placeholder={method === 'code' ? '000 000 000 000' : '192.168.1.20'} placeholderTextColor="#888894"
                      keyboardType={method === 'code' ? 'number-pad' : 'url'} autoCapitalize="none" autoCorrect={false} maxLength={21}
                      accessibilityLabel={t(method === 'code' ? 'web.castCode' : 'web.castIp')}
                      className="h-12 flex-1 rounded-xl bg-zinc-100 px-3 text-base text-zinc-900 dark:bg-zinc-800 dark:text-white" />
                    <Pressable onPress={submit} disabled={!ready} accessibilityRole="button" accessibilityLabel={t('web.cast')}
                      className={`h-12 w-12 items-center justify-center rounded-full bg-indigo-600 ${ready ? '' : 'opacity-40'}`}>
                      <MaterialIcons name="arrow-forward" color="white" size={24} />
                    </Pressable>
                  </View>
                </View>
              )}
              {!youtube && (
                <Pressable accessibilityRole="button" onPress={() => void openWvc()} className="mt-3 flex-row items-center gap-3 rounded-xl bg-zinc-100 p-3 dark:bg-zinc-800">
                  <MaterialIcons name="open-in-new" size={22} color="#818cf8" />
                  <View className="flex-1">
                    <NouText className="font-semibold">Web Video Caster Receiver</NouText>
                    <NouText className="text-xs text-zinc-500 dark:text-zinc-400">{t('web.castWvcHint')}</NouText>
                  </View>
                </Pressable>
              )}
              {!!failure && <NouText accessibilityLiveRegion="polite" className="pt-3 text-sm text-red-600 dark:text-red-400">
                {t(castErrorKey(failure), { device: deviceName || t('web.castDevice') })}
              </NouText>}
              {failure === 'wvc' && <Pressable accessibilityRole="link" className="py-3" onPress={() => void Linking.openURL('https://play.google.com/store/apps/details?id=com.instantbits.cast.webvideo')}>
                <NouText className="font-bold text-indigo-600 dark:text-indigo-300">Web Video Caster · Google Play</NouText>
              </Pressable>}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
