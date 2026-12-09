import { Pressable, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import { settings$ } from '@/states/settings'
import { normalizeWebFabColor, WEB_FAB_COLOR_SWATCHES } from '@/lib/web-fab-color'
import { NouText } from '../NouText'
import { SettingsSection, surfaceCls } from './SettingsTree'

export function SettingsNavigation() {
  const mode = useValue(settings$.serviceNavigationMode)
  const edge = useValue(settings$.stickerEdge)
  const color = useValue(settings$.webFabColor)
  return (
    <View className="gap-8">
      <SettingsSection label={t('settings.navigation.mode')}>
        <View className={surfaceCls}>
          {(['floating', 'stickers', 'stage', 'tinder', 'timeMachine'] as const).map((item) => (
            <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: mode === item }}
              onPress={() => settings$.serviceNavigationMode.set(item)}
              className="flex-row items-center justify-between border-b border-zinc-100 px-4 py-4 dark:border-zinc-800">
              <View className="flex-1">
                <NouText className="font-medium">{t(`settings.navigation.${item}`)}</NouText>
                <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(`settings.navigation.${item}Hint`)}</NouText>
              </View>
              <NouText>{mode === item ? '✓' : ''}</NouText>
            </Pressable>
          ))}
        </View>
      </SettingsSection>
      {mode === 'stickers' ? (
        <SettingsSection label={t('settings.navigation.position')}>
          <View className={surfaceCls}>
            {(['top', 'bottom', 'left', 'right'] as const).map((item) => (
              <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: edge === item }}
                onPress={() => settings$.stickerEdge.set(item)}
                className="flex-row items-center justify-between border-b border-zinc-100 px-4 py-4 dark:border-zinc-800">
                <NouText>{t(`settings.navigation.${item}`)}</NouText>
                <NouText>{edge === item ? '✓' : ''}</NouText>
              </Pressable>
            ))}
          </View>
        </SettingsSection>
      ) : (
        <SettingsSection label={t('settings.floatingButtonColor.label')}>
          <View className={`${surfaceCls} px-4 py-4`}>
            <NouText className="text-sm text-zinc-600 dark:text-zinc-400">{t('settings.floatingButtonColor.hint')}</NouText>
            <View className="mt-4 flex-row flex-wrap gap-3">
              {WEB_FAB_COLOR_SWATCHES.map((swatch) => (
                <Pressable key={swatch.id} accessibilityRole="radio"
                  accessibilityLabel={t(`settings.floatingButtonColor.colors.${swatch.id}`)}
                  accessibilityState={{ checked: normalizeWebFabColor(color) === normalizeWebFabColor(swatch.value) }}
                  onPress={() => settings$.webFabColor.set(swatch.value)}
                  className={`h-11 w-11 items-center justify-center rounded-full border-2 ${normalizeWebFabColor(color) === normalizeWebFabColor(swatch.value) ? 'border-zinc-900 dark:border-white' : 'border-transparent'}`}>
                  <View className="h-7 w-7 rounded-full" style={{ backgroundColor: swatch.color }} />
                </Pressable>
              ))}
            </View>
          </View>
        </SettingsSection>
      )}
    </View>
  )
}
