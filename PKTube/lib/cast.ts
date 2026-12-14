import { PermissionsAndroid, Platform } from 'react-native'
import i18next from 'i18next'
import PKWebModule, { type CastResult } from '@/modules/pk-web'
import { armCastWait, cast$, clearCastWait } from '@/states/cast'
import { claimPlayback } from './playback-coordinator'
import { showToast } from './toast'

/** What a cast attempt could not do, in order of the chain. */
export const castErrorKey = (error: string) => {
  const keys: Record<string, string> = {
    nodevice: 'web.castErrorNodevice',
    nocast: 'web.castErrorNocast',
    connect: 'web.castErrorConnect',
    launch: 'web.castErrorLaunch',
    screen: 'web.castErrorScreen',
    lounge: 'web.castErrorLounge',
    dial: 'web.castErrorDial',
    load: 'web.castErrorLoad',
  }
  return keys[error] ?? 'web.castUnavailable'
}

async function ensureLocalNetworkPermission(): Promise<boolean> {
  // Android 16 gates mDNS discovery and LAN sockets behind the local network permission.
  if (Platform.OS !== 'android' || Number(Platform.Version) < 36) return true
  const request = PermissionsAndroid.request as unknown as (permission: string) => Promise<string>
  const granted = await request('android.permission.ACCESS_LOCAL_NETWORK').catch(() => PermissionsAndroid.RESULTS.DENIED)
  if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
    showToast(i18next.t('web.castLocalNetwork'))
    return false
  }
  return true
}

function reportCastResult(result: CastResult, deviceName = '') {
  if (result.started) {
    showToast(i18next.t('web.castStartedOn', { device: deviceName || i18next.t('web.castDevice') }))
  } else if (result.reason === 'unsupported') {
    showToast(i18next.t('web.castUnsupported'))
  } else if (result.reason === 'failed') {
    showToast(i18next.t(castErrorKey(String(result.error ?? '')), { device: deviceName }))
  } else {
    showToast(i18next.t('web.castUnavailable'))
  }
}

/** Sends a detected stream to the Default Media Receiver of [deviceId]; the phone player is untouched. */
export async function castWebStream(
  video: { url: string; title: string; referer?: string; userAgent?: string; cookies?: string },
  options: { positionMs?: number; rate?: number; deviceId?: string } = {},
): Promise<CastResult> {
  if (!(await ensureLocalNetworkPermission())) {
    return { started: false, reason: 'unavailable' }
  }
  if (!options.deviceId) {
    cast$.streams.set([])
    cast$.pending.set({
      kind: 'stream',
      url: video.url,
      title: video.title,
      positionMs: Math.max(0, options.positionMs ?? 0),
      rate: options.rate ?? 1,
      referer: video.referer ?? '',
      userAgent: video.userAgent ?? '',
      cookies: video.cookies ?? '',
    })
    cast$.pickerOpen.set(true)
    return { started: false, reason: 'unavailable' }
  }
  armCastWait(video.url)
  const deviceName = cast$.devices.peek().find((device) => device.id === options.deviceId)?.name ?? ''
  const result = await PKWebModule.castVideo(
    video.url,
    video.title,
    Math.max(0, options.positionMs ?? 0),
    options.rate ?? 1,
    options.deviceId,
    video.referer ?? '',
    video.userAgent ?? '',
    video.cookies ?? '',
  )
  if (!result.started) clearCastWait(video.url)
  reportCastResult(result, deviceName)
  return result
}

/** Sends a YouTube video to YouTube's own receiver on [deviceId], over CASTV2 or DIAL. */
export async function castYouTubeVideo(
  video: {
    videoId: string
    title?: string
    positionSec?: number
    listId?: string
  },
  deviceId?: string,
): Promise<CastResult> {
  if (!(await ensureLocalNetworkPermission())) {
    return { started: false, reason: 'unavailable' }
  }
  if (!deviceId) {
    cast$.streams.set([])
    cast$.pending.set({
      kind: 'youtube',
      videoId: video.videoId,
      title: video.title ?? '',
      positionSec: Math.max(0, Math.floor(video.positionSec ?? 0)),
      listId: video.listId ?? '',
    })
    cast$.pickerOpen.set(true)
    return { started: false, reason: 'unavailable' }
  }
  const waitKey = `youtube:${video.videoId}`
  armCastWait(waitKey)
  const deviceName = cast$.devices.peek().find((device) => device.id === deviceId)?.name ?? ''
  const result = await PKWebModule.castYouTube(
    video.videoId,
    video.title ?? '',
    Math.max(0, Math.floor(video.positionSec ?? 0)),
    video.listId ?? '',
    deviceId,
  )
  if (!result.started) clearCastWait(waitKey)
  reportCastResult(result, deviceName)
  return result
}

/** Runs the cast the device picker was opened for, on the device the user chose. */
export async function castPendingTo(deviceId: string): Promise<CastResult> {
  const pending = cast$.pending.peek()
  cast$.pending.set(null)
  cast$.pickerOpen.set(false)
  if (!pending) return { started: false, reason: 'unavailable' }
  // One sound at a time: the television takes over from the phone's players.
  claimPlayback({ kind: 'cast', id: pending.kind === 'youtube' ? pending.videoId : pending.url })
  if (pending.kind === 'youtube') {
    return castYouTubeVideo(
      { videoId: pending.videoId, title: pending.title, positionSec: pending.positionSec, listId: pending.listId },
      deviceId,
    )
  }
  return castWebStream(
    { url: pending.url, title: pending.title, referer: pending.referer, userAgent: pending.userAgent, cookies: pending.cookies },
    { positionMs: pending.positionMs, rate: pending.rate, deviceId },
  )
}
