/** Holds playback at 2× and restores the speed that was active on touch down. */
type TimerScheduler = {
  setTimeout: (callback: () => void, delay: number) => unknown
  clearTimeout: (timer: unknown) => void
}

export function createLongPressSpeedController(
  setRate: (rate: number) => void,
  delay = 450,
  timers: TimerScheduler = {
    setTimeout: (callback, duration) => setTimeout(callback, duration),
    clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  },
) {
  let timer: unknown
  let previousRate = 1
  let active = false

  const cancel = () => {
    if (timer !== undefined) timers.clearTimeout(timer)
    timer = undefined
    if (!active) return
    active = false
    if (previousRate !== 2) setRate(previousRate)
  }

  return {
    start(rate: number) {
      cancel()
      previousRate = Number.isFinite(rate) && rate > 0 ? rate : 1
      timer = timers.setTimeout(() => {
        timer = undefined
        active = true
        if (previousRate !== 2) setRate(2)
      }, delay)
    },
    cancel,
    get active() {
      return active
    },
  }
}
