import { t } from 'i18next'
import PKWebModule, { type CastResult } from '@/modules/pk-web'
import { cast$, refreshCastStatus, type CastStreamOption } from '@/states/cast'
import { settings$ } from '@/states/settings'
import type { PlayerAudio } from '@/content/cast-audio'
import { claimPlayback } from './playback-coordinator'
import { showToast } from './toast'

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
    code: 'web.castErrorCode',
    pairing: 'web.castPairingFailed',
    unsupported: 'web.castUnsupported',
    wvc: 'web.castWvcMissing',
  }
  return keys[error] ?? 'web.castUnavailable'
}

// Native completion is authoritative. A previous session may still be connected
// during launch; seeing it in a poll must not open the wrong remote or pause the phone.
async function start(id: string, send: () => Promise<CastResult>): Promise<CastResult> {
  if (cast$.connecting.peek()) return { started: false, reason: 'unavailable' }
  cast$.connecting.set(true)
  try {
    const result = await send().catch((): CastResult => ({ started: false, reason: 'failed', error: 'connect' }))
    const status = await refreshCastStatus()
    if (result.started && status.connected) {
      claimPlayback({ kind: 'cast', id })
      cast$.pending.set(null)
      cast$.pickerOpen.set(false)
      cast$.remoteOpen.set(true)
    } else if (!cast$.pickerOpen.peek()) {
      showToast(t(castErrorKey(result.error ?? result.reason), { device: status.device || t('web.castDevice') }))
    }
    return result
  } finally {
    cast$.connecting.set(false)
  }
}

export async function castWebStream(
  video: CastStreamOption,
  options: { positionMs?: number; rate?: number; deviceId?: string; bufferMinutes?: number; cacheMb?: number; prefetchMinutes?: number } = {},
): Promise<CastResult> {
  const { url, title, referer = '', userAgent = '', cookies = '' } = video
  const positionMs = Math.max(0, options.positionMs ?? 0)
  const rate = options.rate ?? 1
  const bufferMinutes = Math.max(1, Math.min(30, Math.round(options.bufferMinutes ?? settings$.streamBufferMinutes.peek())))
  const cacheMb = Math.max(0, Math.min(8192, Math.round(options.cacheMb ?? settings$.streamCacheMb.peek())))
  const prefetchMinutes = Math.max(0, Math.min(120, Math.round(options.prefetchMinutes ?? settings$.streamPrefetchMinutes.peek())))
  if (!options.deviceId) {
    cast$.pending.set({ kind: 'stream', url, title, positionMs, rate, bufferMinutes, cacheMb, prefetchMinutes, referer, userAgent, cookies })
    cast$.pickerOpen.set(true)
    return { started: false, reason: 'unavailable' }
  }
  const nativeOptions = JSON.stringify({ cookies, bufferMinutes, cacheMb, prefetchMinutes })
  return start(url, () => PKWebModule.castVideo(url, title, positionMs, rate, options.deviceId, referer, userAgent, nativeOptions))
}

export async function castYouTubeVideo(
  video: { videoId: string; title?: string; positionSec?: number; listId?: string; audio?: PlayerAudio },
  deviceId?: string,
): Promise<CastResult> {
  const { videoId, title = '', listId = '' } = video
  const positionSec = Math.max(0, Math.floor(video.positionSec ?? 0))
  if (!deviceId) {
    cast$.pending.set({ kind: 'youtube', videoId, title, positionSec, listId, audio: video.audio })
    cast$.pickerOpen.set(true)
    return { started: false, reason: 'unavailable' }
  }
  const audio = JSON.stringify({ ...video.audio, preferFrench: settings$.castPreferFrench.peek() !== false })
  return start(videoId, () => PKWebModule.castYouTube(videoId, title, positionSec, listId, deviceId, audio))
}

export async function castPendingTo(deviceId: string): Promise<CastResult> {
  const pending = cast$.pending.peek()
  if (!pending) return { started: false, reason: 'unavailable' }
  if (pending.kind === 'youtube') return castYouTubeVideo(pending, deviceId)
  return castWebStream(pending, {
    positionMs: pending.positionMs, rate: pending.rate, deviceId,
    bufferMinutes: pending.bufferMinutes, cacheMb: pending.cacheMb, prefetchMinutes: pending.prefetchMinutes,
  })
}
