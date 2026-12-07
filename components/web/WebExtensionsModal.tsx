import { Modal, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useValue } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import { WebExtensions } from './WebExtensions'

/**
 * The add-on manager, reachable from the YouTube and YouTube Music menus.
 * Inside PK Vidéocaster it keeps its own page (with the tab's address and
 * desktop switch); everywhere else this sheet shows the same manager without
 * page controls.
 */
export const WebExtensionsModal = () => {
  const open = useValue(ui$.webExtensionsOpen)
  const browserOpen = useValue(ui$.webOpen)
  if (!open || browserOpen) return null
  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={() => ui$.webExtensionsOpen.set(false)}>
      <SafeAreaView className="flex-1 bg-white dark:bg-zinc-950" edges={['top', 'bottom']}>
        <View className="flex-1">
          <WebExtensions desktop={false} pageUrl="" onDesktopMode={() => undefined} showPage={false} />
        </View>
      </SafeAreaView>
    </Modal>
  )
}
