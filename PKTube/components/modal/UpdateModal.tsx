import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'
import { useEffect, useRef, useState } from 'react'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import { ui$ } from '@/states/ui'
import { mainClient } from '@/lib/main-client'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { NouText } from '../NouText'
import { NouButton } from '../button/NouButton'
import { BaseCenterModal } from './BaseCenterModal'
import { settings$ } from '@/states/settings'
import { version } from '../../package.json'

type Phase = 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'

const formatSize = (bytes?: number) => {
  if (!bytes || bytes <= 0) return ''
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function UpdateModal() {
  const open = useValue(ui$.updateModalOpen)
  const [phase, setPhase] = useState<Phase>('checking')
  const [result, setResult] = useState<any>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const checkStarted = useRef(false)

  const close = () => ui$.updateModalOpen.set(false)

  const check = async () => {
    setPhase('checking')
    setError('')
    setResult(null)
    try {
      const res = await (mainClient as any).checkForUpdate?.(settings$.updateChannel.get())
      if (res.status === 'available') {
        setResult(res)
        setPhase('available')
      } else if (res.status === 'not-available') {
        setPhase('up-to-date')
      } else {
        setError(res.message || t('update.error'))
        setPhase('error')
      }
    } catch (e: any) {
      setError(e?.message || t('update.error'))
      setPhase('error')
    }
  }

  const download = async () => {
    setPhase('downloading')
    setProgress(0)
    setError('')
    try {
      const res = await (mainClient as any).downloadUpdate?.(settings$.updateChannel.get())
      if (res?.status === 'downloaded') {
        setPhase('downloaded')
      } else if (res?.status === 'not-available') {
        setPhase('up-to-date')
      } else {
        setError(res?.message || t('update.error'))
        setPhase('error')
      }
    } catch (e: any) {
      setError(e?.message || t('update.error'))
      setPhase('error')
    }
  }

  const install = async () => {
    try {
      await (mainClient as any).installUpdate?.()
    } catch (e: any) {
      setError(e?.message || t('update.error'))
      setPhase('error')
    }
  }

  useEffect(() => {
    if (!open) {
      checkStarted.current = false
      return
    }
    if (checkStarted.current) return
    checkStarted.current = true
    void check()
  }, [open])

  useEffect(() => {
    if (!open) return
    let sub: any
    try {
      sub = (NouTubeViewModule as any).addListener?.('updateProgress', (event: any) => {
        const value = Number(event?.progress)
        if (Number.isFinite(value)) setProgress(Math.max(0, Math.min(100, value)))
      })
    } catch {}
    return () => {
      try {
        sub?.remove?.()
      } catch {}
    }
  }, [open])

  if (!open) return null

  const notes = String(result?.notes || '').trim()
  const size = formatSize(Number(result?.size))

  return (
    <BaseCenterModal onClose={close} align="center" containerClassName="w-[28rem] max-w-[92vw]">
      <View className="px-5 py-5 gap-4">
        <View className="flex-row items-center justify-between">
          <View>
            <NouText className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">
              {t('update.title')}
            </NouText>
            <NouText className="mt-1 text-xl font-semibold">PKTube v{version}</NouText>
          </View>
          <Pressable onPress={close} hitSlop={10} className="h-9 w-9 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-800">
            <NouText className="text-lg">×</NouText>
          </Pressable>
        </View>

        {phase === 'checking' ? (
          <View className="items-center gap-3 py-6">
            <ActivityIndicator />
            <NouText className="text-sm text-zinc-500">{t('update.checking')}</NouText>
          </View>
        ) : null}

        {phase === 'up-to-date' ? (
          <View className="gap-3">
            <NouText className="text-sm text-zinc-600 dark:text-zinc-300">{t('update.upToDate')}</NouText>
            <NouButton size="2" onPress={() => void check()}>
              {t('update.check')}
            </NouButton>
          </View>
        ) : null}

        {phase === 'available' ? (
          <View className="gap-3">
            <NouText className="text-base font-semibold">
              {t('update.available', { version: result?.version })}
            </NouText>
            {size ? <NouText className="text-xs text-zinc-500">{t('update.size', { size })}</NouText> : null}
            {notes ? (
              <View className="gap-1">
                <NouText className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  {t('update.notes')}
                </NouText>
                <ScrollView className="max-h-56 rounded-xl bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2">
                  <NouText selectable className="text-sm leading-5 text-zinc-700 dark:text-zinc-200">
                    {notes}
                  </NouText>
                </ScrollView>
              </View>
            ) : null}
            <View className="flex-row gap-2">
              <NouButton size="2" onPress={() => void download()}>
                {t('update.download')}
              </NouButton>
              <NouButton size="2" variant="outline" onPress={close}>
                {t('update.later')}
              </NouButton>
            </View>
          </View>
        ) : null}

        {phase === 'downloading' ? (
          <View className="gap-3">
            <NouText className="text-sm text-zinc-600 dark:text-zinc-300">
              {t('update.downloadingVersion', { version: result?.version })}
            </NouText>
            <View className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <View className="h-full rounded-full bg-indigo-500" style={{ width: `${progress}%` }} />
            </View>
            <NouText className="text-xs text-zinc-500">{progress}%</NouText>
          </View>
        ) : null}

        {phase === 'downloaded' ? (
          <View className="gap-3">
            <NouText className="text-sm text-zinc-600 dark:text-zinc-300">{t('update.ready')}</NouText>
            <View className="flex-row gap-2">
              <NouButton size="2" onPress={() => void install()}>
                {t('update.install')}
              </NouButton>
              <NouButton size="2" variant="outline" onPress={close}>
                {t('update.later')}
              </NouButton>
            </View>
          </View>
        ) : null}

        {phase === 'error' ? (
          <View className="gap-3">
            <NouText className="text-sm text-red-500">{error || t('update.error')}</NouText>
            <NouButton size="2" onPress={() => void check()}>
              {t('update.retry')}
            </NouButton>
          </View>
        ) : null}
      </View>
    </BaseCenterModal>
  )
}
