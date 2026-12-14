import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from 'i18next'
import PKWebModule from '@/modules/pk-web'
import { cast$, refreshCastDevices, setCastScanning } from '@/states/cast'
import { castPendingTo } from '@/lib/cast'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { MaterialButton } from '../button/IconButtons'
import { NouText } from '../NouText'

/**
 * The device picker: PKTube's own list of the televisions on the network,
 * found through mDNS (Cast receivers) and SSDP (DIAL televisions). A device
 * found by both keeps both transports.
 */
export function CastDevicePicker() {
  const castSupported = PKWebModule.castSupported === true
  const open = useValue(cast$.pickerOpen)
  const devices = useValue(cast$.devices)
  const pending = useValue(cast$.pending)
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!open || !castSupported) return
    setBusy('')
    void setCastScanning(true)
    const refresh = () => {
      void refreshCastDevices()
    }
    refresh()
    // Discovery answers at its own pace: a television takes a few seconds to
    // show up, so the list keeps refreshing while the picker is open.
    const timer = setInterval(refresh, 1200)
    return () => {
      clearInterval(timer)
      void setCastScanning(false)
    }
  }, [open, castSupported])

  if (!castSupported) return null

  const close = () => {
    cast$.pending.set(null)
    cast$.pickerOpen.set(false)
  }

  const choose = async (id: string) => {
    setBusy(id)
    await castPendingTo(id)
    setBusy('')
  }

  const youtubeOnly = pending?.kind === 'youtube'
  const visible = youtubeOnly ? devices : devices.filter((device) => device.cast)
  const dialOnly = devices.filter((device) => !device.cast && device.dial).length

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
      <View className="flex-1 justify-end bg-black/50">
        <View className="rounded-t-3xl bg-white p-5 dark:bg-zinc-900" style={{ paddingBottom: insets.bottom + 16 }}>
          <View className="flex-row items-center">
            <NouText className="flex-1 text-lg font-bold">{t('web.castDevices')}</NouText>
            <MaterialButton name="close" accessibilityLabel={t('web.close')} onPress={close} />
          </View>
          <NouText className="pb-2 text-xs text-zinc-500">
            {youtubeOnly ? t('web.castPickerHintYouTube') : t('web.castPickerHintStream')}
          </NouText>
          {visible.length === 0 ? (
            <View className="items-center gap-3 py-8">
              <ActivityIndicator size="large" color="#6366f1" />
              <NouText className="text-center text-sm text-zinc-500">{t('web.castNoDevices')}</NouText>
              <NouText className="text-center text-xs text-zinc-400">{t('web.castNoDevicesHint')}</NouText>
            </View>
          ) : (
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
              {visible.map((device) => (
                <Pressable
                  key={device.id}
                  accessibilityRole="button"
                  accessibilityLabel={device.name}
                  disabled={busy !== ''}
                  onPress={() => void choose(device.id)}
                  className="flex-row items-center border-b border-zinc-200 py-3 active:bg-zinc-100 dark:border-zinc-800 dark:active:bg-zinc-800"
                >
                  <MaterialIcons
                    name={device.cast ? 'cast' : 'tv'}
                    size={24}
                    color={busy === device.id ? '#6366f1' : '#71717a'}
                    style={{ marginRight: 12 }}
                  />
                  <View className="flex-1">
                    <NouText className="font-semibold">{device.name}</NouText>
                    <NouText className="text-xs text-zinc-500">
                      {[device.manufacturer, device.model].filter(Boolean).join(' · ') ||
                        (device.cast ? t('web.castTransportCast') : t('web.castTransportDial'))}
                    </NouText>
                  </View>
                  {busy === device.id ? (
                    <ActivityIndicator size="small" color="#6366f1" />
                  ) : (
                    <NouText className="text-xs text-zinc-400">
                      {device.cast ? t('web.castTransportCast') : t('web.castTransportDial')}
                    </NouText>
                  )}
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!youtubeOnly && dialOnly > 0 && (
            <NouText className="pt-2 text-xs text-zinc-500">{t('web.castDialOnlyStreams', { count: dialOnly })}</NouText>
          )}
          <NouText className="pt-3 text-xs text-zinc-400">{t('web.castPickerHint')}</NouText>
        </View>
      </View>
    </Modal>
  )
}
