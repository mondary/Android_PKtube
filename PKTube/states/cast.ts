import { observable } from '@legendapp/state'
import type { PlayerAudio } from '@/content/cast-audio'
import PKWebModule, { type CastDevice, type CastStatus, type VideoSource } from '@/modules/pk-web'

export type CastStreamOption = VideoSource & { title: string }

type PendingCast =
  | { kind: 'youtube'; videoId: string; title: string; positionSec: number; listId: string; audio?: PlayerAudio }
  | (CastStreamOption & { kind: 'stream'; positionMs: number; rate: number; bufferMinutes: number; cacheMb: number; prefetchMinutes: number })

export const cast$ = observable<{
  status: CastStatus
  remoteOpen: boolean
  connecting: boolean
  streams: CastStreamOption[]
  devices: CastDevice[]
  pickerOpen: boolean
  pending: PendingCast | null
}>({
  status: { connected: false },
  remoteOpen: false,
  connecting: false,
  streams: [],
  devices: [],
  pickerOpen: false,
  pending: null,
})

export async function refreshCastStatus(): Promise<CastStatus> {
  if (PKWebModule.castSupported !== true) return { connected: false }
  try {
    const status = await PKWebModule.castStatus()
    cast$.status.set(status)
    return status
  } catch {
    return cast$.status.peek()
  }
}
