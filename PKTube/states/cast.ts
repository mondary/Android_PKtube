import { observable } from '@legendapp/state'
import PKWebModule, { type CastStatus } from '@/modules/pk-web'

export type CastStreamOption = {
  url: string
  title: string
  label?: string
}

const WAIT_TIMEOUT_MS = 60_000

export const cast$ = observable<{
  status: CastStatus
  remoteOpen: boolean
  waitingFor: string
  waitingSince: number
  streams: CastStreamOption[]
}>({
  status: { connected: false },
  remoteOpen: false,
  waitingFor: '',
  waitingSince: 0,
  streams: [],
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

export async function refreshCastStatus(): Promise<CastStatus> {
  if (PKWebModule.castSupported !== true) return { connected: false }
  try {
    const status = await PKWebModule.castStatus()
    cast$.status.set(status)
    const waiting = cast$.waitingFor.peek()
    if (waiting) {
      const matched = waiting.startsWith('youtube:')
        ? Boolean(status.connected && status.mode === 'youtube')
        : Boolean(status.connected && status.loaded && status.url === waiting)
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
