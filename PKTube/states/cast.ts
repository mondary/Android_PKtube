import { observable } from '@legendapp/state'
import PKWebModule, { type CastDevice, type CastStatus } from '@/modules/pk-web'

export type CastStreamOption = {
  url: string
  title: string
  label?: string
}

export type CastDeviceOption = CastDevice

const WAIT_TIMEOUT_MS = 90_000

export const cast$ = observable<{
  status: CastStatus
  remoteOpen: boolean
  /** What the last cast asked for, so polling knows when the remote may open. */
  waitingFor: string
  waitingSince: number
  streams: CastStreamOption[]
  devices: CastDeviceOption[]
  pickerOpen: boolean
  /** What the picker is for: a YouTube video, or a PK Vidéocaster stream. */
  pending:
    | { kind: 'youtube'; videoId: string; title: string; positionSec: number; listId: string }
    | {
        kind: 'stream'
        url: string
        title: string
        positionMs: number
        rate: number
        referer: string
        userAgent: string
        cookies: string
      }
    | null
  /** An error reported by a cast attempt, shown once by the picker or the remote. */
  lastError: string
}>({
  status: { connected: false },
  remoteOpen: false,
  waitingFor: '',
  waitingSince: 0,
  streams: [],
  devices: [],
  pickerOpen: false,
  pending: null,
  lastError: '',
})

/** Marks a cast request in flight so polling wakes up and opens the remote once connected. */
export function armCastWait(target: string) {
  cast$.waitingFor.set(target)
  cast$.waitingSince.set(Date.now())
  void refreshCastStatus()
}

export function clearCastWait(expected?: string) {
  if (expected && cast$.waitingFor.peek() !== expected) return
  cast$.waitingFor.set('')
  cast$.waitingSince.set(0)
}

/** Starts (or stops) the mDNS and SSDP search while the device picker is open. */
export async function setCastScanning(scanning: boolean) {
  if (PKWebModule.castSupported !== true) return
  try {
    await PKWebModule.castScan(scanning)
  } catch {
    // Without the local network permission the scan simply finds nothing.
  }
}

export async function refreshCastDevices(): Promise<CastDeviceOption[]> {
  if (PKWebModule.castSupported !== true) return []
  try {
    const devices = await PKWebModule.castDevices()
    cast$.devices.set(devices)
    return devices
  } catch {
    return cast$.devices.peek()
  }
}

export async function refreshCastStatus(): Promise<CastStatus> {
  if (PKWebModule.castSupported !== true) return { connected: false }
  try {
    const status = await PKWebModule.castStatus()
    cast$.status.set(status)
    const waiting = cast$.waitingFor.peek()
    if (waiting) {
      const matched = waiting.startsWith('youtube:')
        ? Boolean(status.connected && status.mode === 'youtube')
        : Boolean(status.connected && status.mode === 'media' && status.loaded)
      if (matched) {
        clearCastWait()
        cast$.remoteOpen.set(true)
      } else if (Date.now() - cast$.waitingSince.peek() > WAIT_TIMEOUT_MS) {
        clearCastWait()
      }
    }
    return status
  } catch {
    return cast$.status.peek()
  }
}
