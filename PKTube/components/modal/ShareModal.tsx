import { Pressable, View } from 'react-native'
import { BaseCenterModal } from './BaseCenterModal'
import { ui$ } from '@/states/ui'
import { NouText } from '../NouText'
import { useValue } from '@legendapp/state/react'
import { share } from '@/lib/share'
import { fixSharingUrl } from '@/lib/page'
import { formatTimecode, withTimecode, withoutTimecode } from '@/lib/share-link'
import MaterialIcons from '@react-native-vector-icons/material-icons'

import { t } from 'i18next'
import { useTwColor } from '@/lib/theme'

const ShareModalContent: React.FC<{ pageUrl: string; videoUrl: string; position?: number }> = ({
  pageUrl,
  videoUrl,
  position = 0,
}) => {
  const tw = useTwColor()
  const onClose = () => ui$.shareModalUrls.set(null)
  const videoUrlWithoutTime = fixSharingUrl(withoutTimecode(videoUrl))
  const videoTime = Math.max(0, Math.floor(position))
  const timedUrl = videoTime > 0 ? fixSharingUrl(withTimecode(videoUrlWithoutTime, videoTime)) : ''

  const options = [
    { label: t('modals.sharePageUrl', 'Page URL'), icon: 'language' as const, url: pageUrl },
    {
      label: t('modals.shareVideoUrl', 'Video URL'),
      icon: 'smart-display' as const,
      url: videoUrlWithoutTime,
    },
    ...(timedUrl
      ? [
          {
            label: t('modals.shareVideoAtTime', {
              time: formatTimecode(videoTime),
              defaultValue: 'Video URL at {{time}}',
            }),
            icon: 'schedule' as const,
            url: timedUrl,
          },
        ]
      : []),
  ]

  return (
    <BaseCenterModal onClose={onClose} containerClassName="w-[24rem] max-w-[88vw]">
      <View className="p-6">
        <NouText className="text-lg font-semibold text-center">{t('menus.share')}</NouText>
        <View className="mt-4 gap-3">
          {options.map((option) => (
            <Pressable
              key={option.label}
              onPress={() => {
                onClose()
                share(option.url)
              }}
              className="flex-row items-center gap-3 rounded-xl border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-4 py-3"
            >
              <MaterialIcons name={option.icon} size={22} color={tw('zinc-500')} />
              <View className="flex-1">
                <NouText className="font-medium">{option.label}</NouText>
                <NouText className="mt-1 text-xs text-zinc-500 dark:text-zinc-400" numberOfLines={1}>
                  {fixSharingUrl(option.url)}
                </NouText>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    </BaseCenterModal>
  )
}

export const ShareModal = () => {
  const shareModalUrls = useValue(ui$.shareModalUrls)

  if (!shareModalUrls) {
    return null
  }

  return <ShareModalContent {...shareModalUrls} />
}
