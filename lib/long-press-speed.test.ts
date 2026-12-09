import { describe, expect, test } from 'bun:test'
import { createLongPressSpeedController } from './long-press-speed'

describe('long-press playback speed', () => {
  test('temporarily switches to 2× and restores the previous rate on release', () => {
    const rates: number[] = []
    let timer: (() => void) | undefined
    const hold = createLongPressSpeedController((rate) => rates.push(rate), 450, {
      setTimeout: (callback) => { timer = callback; return 1 },
      clearTimeout: () => { timer = undefined },
    })

    hold.start(1.5)
    timer?.()
    expect(hold.active).toBe(true)
    expect(rates).toEqual([2])

    hold.cancel()
    expect(hold.active).toBe(false)
    expect(rates).toEqual([2, 1.5])
  })

  test('does not change speed when released before the hold threshold', () => {
    const rates: number[] = []
    let timer: (() => void) | undefined
    const hold = createLongPressSpeedController((rate) => rates.push(rate), 450, {
      setTimeout: (callback) => { timer = callback; return 1 },
      clearTimeout: () => { timer = undefined },
    })

    hold.start(1)
    hold.cancel()
    timer?.()

    expect(rates).toEqual([])
  })

  test('consumes the hold without changing a player already at 2×', () => {
    const rates: number[] = []
    let timer: (() => void) | undefined
    const hold = createLongPressSpeedController((rate) => rates.push(rate), 450, {
      setTimeout: (callback) => { timer = callback; return 1 },
      clearTimeout: () => { timer = undefined },
    })

    hold.start(2)
    timer?.()
    expect(hold.active).toBe(true)
    hold.cancel()

    expect(rates).toEqual([])
  })
})
