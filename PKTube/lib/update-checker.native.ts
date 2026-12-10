import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'
import { AppState, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { changeLanguage, t } from 'i18next'
import { getLocales } from 'expo-localization'
import { resolveI18nLanguageFromExpoLocale } from './i18n'
import { mainClient } from './main-client'
import { pushToast } from '@/states/toast'
import { ui$ } from '@/states/ui'
import { isAndroid } from './utils'
import { settings$ } from '@/states/settings'
import NouTubeViewModule from '@/modules/nou-tube-view'

// F-Droid builds strip expo-notifications; NouTube's own module posts the
// notifications on Android then, like the feed ones.
let Notifications: typeof import('expo-notifications') | null = null
try {
  Notifications = require('expo-notifications')
} catch (error) {
  console.warn('expo-notifications unavailable:', error)
}

type NativeNotifications = Omit<typeof NouTubeViewModule, 'addListener'> & {
  areNotificationsEnabled?: () => boolean
  postNotification?: (channelId: string, channelName: string, id: number, title: string, body: string) => void
}
const nativeNotifications =
  Platform.OS === 'android' && !Notifications && NouTubeViewModule.areNotificationsEnabled
    ? (NouTubeViewModule as NativeNotifications)
    : null
const canNotify = Boolean(Notifications || nativeNotifications)

const LAST_CHECK_KEY = 'pktube.update.lastCheckAt'
const ANNOUNCED_KEY = 'pktube.update.announcedVersion'
const TASK_NAME = 'noutube-update-check'
const CHANNEL_ID = 'app-updates'
// Foreground checks stay light; the background task runs at most every 6 h and
// the system batches it anyway.
const FOREGROUND_THROTTLE = 60 * 60 * 1000
const BACKGROUND_INTERVAL = 360

const isAppActive = () => AppState.currentState === 'active'

async function applyNotificationLanguage() {
  const language = settings$.language.get() || resolveI18nLanguageFromExpoLocale(getLocales()[0]) || 'en'
  await changeLanguage(language)
}

async function ensureChannel() {
  if (Notifications && Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: t('update.title'),
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: null,
    })
  }
}

async function canDeliver(): Promise<boolean> {
  if (Notifications) return (await Notifications.getPermissionsAsync()).granted
  return nativeNotifications?.areNotificationsEnabled?.() ?? false
}

/** Announces a version once, by toast while in the app or a notification. */
async function announce(version: string): Promise<void> {
  const announced = await AsyncStorage.getItem(ANNOUNCED_KEY)
  if (announced === version) return
  await AsyncStorage.setItem(ANNOUNCED_KEY, version)
  const body = t('update.availableToast', { version })
  const openUpdateModal = () => ui$.updateModalOpen.set(true)
  if (isAppActive()) {
    pushToast(body, openUpdateModal)
    return
  }
  if (!canNotify || !(await canDeliver())) return
  await ensureChannel()
  if (Notifications) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `PKTube ${version}`,
        body,
        data: { pktubeUpdate: true },
      },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
    })
    return
  }
  nativeNotifications?.postNotification?.(CHANNEL_ID, t('update.title'), Date.now() % 0x7fffffff, `PKTube ${version}`, body)
}

/** Throttled check; announces a new version once, by toast or notification. */
export async function checkForUpdateNow(): Promise<void> {
  if (!isAndroid || !canNotify) return
  const last = Number((await AsyncStorage.getItem(LAST_CHECK_KEY)) || 0)
  if (Date.now() - last < FOREGROUND_THROTTLE) return
  await AsyncStorage.setItem(LAST_CHECK_KEY, String(Date.now()))
  try {
    const result = await (mainClient as any).checkForUpdate?.(settings$.updateChannel.get())
    if (result.status === 'available' && result.version) await announce(result.version)
  } catch (error) {
    console.warn('Update check failed:', error)
  }
}

export function listenUpdateChecks(): () => void {
  void checkForUpdateNow()
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') void checkForUpdateNow()
  })
  return () => subscription.remove()
}

TaskManager.defineTask(TASK_NAME, async () => {
  try {
    await applyNotificationLanguage()
    await checkForUpdateNow()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch (error) {
    console.error('Background update check failed:', error)
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

export async function syncUpdateCheckTask(): Promise<void> {
  if (!isAndroid || !canNotify) return
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return
    const registered = await TaskManager.isTaskRegisteredAsync(TASK_NAME)
    if (!registered) await BackgroundTask.registerTaskAsync(TASK_NAME, { minimumInterval: BACKGROUND_INTERVAL })
  } catch (error) {
    console.error('Update background task registration failed:', error)
  }
}
