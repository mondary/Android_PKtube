import { describe, expect, jest, mock, test } from 'bun:test'
import { parseHTML } from 'linkedom'
import { gestureHudStyles, type GestureHudStyle } from '../lib/gesture-zones'
import { getCadrageLevel, setCadrageLevel } from './cadrage-v2'
import { installGesturesV9 } from './gestures-v9'

// linkedom keeps a style's values but not its priorities.
Object.getPrototypeOf(parseHTML('<p></p>').document.querySelector('p')!.style).getPropertyPriority = () => ''

// The fullscreen YouTube player: a 1000 x 400 screen, the left zone for
// brightness and the right one for volume.
const PAGE = `
  <html>
    <head></head>
    <body>
      <div id="player-container-id">
        <div id="movie_player">
          <div class="html5-video-container"><video></video></div>
          <yt-progress-bar class="ytPlayerProgressBarHost">
            <div class="ytPlayerProgressBarDragContainer"><div class="ytPlayerProgressBarProgressBar" role="slider"></div></div>
          </yt-progress-bar>
        </div>
      </div>
    </body>
  </html>
`

type Touch = { identifier: number; clientX: number; clientY: number }

// What the page script reads as bare globals on a real page.
const GLOBALS = [
  'window',
  'document',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLVideoElement',
  'localStorage',
  'innerWidth',
  'innerHeight',
] as const

function fullscreenPlayer() {
  const settings: Record<string, unknown> = {
    gesturesV9: false,
    gestureLeftEnd: 40,
    gestureRightStart: 60,
    gestureLeftAction: 'brightness',
    gestureRightAction: 'volume',
    gestureSensitivity: 2,
    gestureHud: 'center',
    cadrageV2: false,
  }
  const setBrightness = mock((_token: string, _value: number) => {})
  const setVolumeIndex = mock((_token: string, _index: number) => {})
  const setPlaybackRate = mock((_rate: number) => {})
  // The window linkedom hands out is a proxy over the real global object, so
  // the page's own globals go through its second argument: set on the proxy,
  // they would leak into every other test file.
  const dom = parseHTML(PAGE, {
    isAndroid: true,
    NouTubeToken: 'main-frame',
    TouchEvent: class TestTouchEvent {
      constructor(type: string, init: TouchEventInit) {
        return touchEvent(type, [], (init.changedTouches ?? []) as Touch[])
      }
    },
    NouTube: { getSettings: () => settings, setPlaybackRate },
    NouTubeI: {
      setBrightness,
      setVolumeIndex,
      getBrightness: () => 0.5,
      getVolumeSteps: () => 15,
      getVolumeIndex: () => 10,
    },
  })
  const { window: win, document } = dom
  const root = document.getElementById('player-container-id')!
  Object.defineProperty(document, 'fullscreenElement', { value: root, configurable: true })

  const previous = GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  const values: Record<(typeof GLOBALS)[number], unknown> = {
    window: win,
    document,
    Node: dom.Node,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    // linkedom gives a video the class of any element.
    HTMLVideoElement: dom.HTMLElement,
    localStorage: { getItem: () => null, setItem: () => {} },
    innerWidth: 1000,
    innerHeight: 400,
  }
  for (const name of GLOBALS) {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true })
  }

  // The gestures start off, so that turning them on installs their listeners
  // on this page's own window. Entering fullscreen drops what a previous page left pending.
  installGesturesV9()
  document.dispatchEvent(new win.Event('fullscreenchange'))
  settings.gesturesV9 = true
  win.dispatchEvent(new win.Event('noutube:settings'))

  const video = document.querySelector('video')!
  // On the real page, the picture is what the fingers land on.
  document.elementFromPoint = () => video
  const touchEvent = (type: string, touches: Touch[], changedTouches = touches) => {
    const event = new win.Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
    Object.defineProperty(event, 'touches', { value: touches.map(t => ({ ...t, target: video })) })
    Object.defineProperty(event, 'changedTouches', { value: changedTouches })
    Object.defineProperty(event, 'composedPath', { value: () => [video] })
    return event
  }
  return {
    document,
    settings,
    setBrightness,
    setVolumeIndex,
    setPlaybackRate,
    swipe: (from: Touch, to: Touch) => {
      video.dispatchEvent(touchEvent('touchstart', [from]))
      video.dispatchEvent(touchEvent('touchmove', [to]))
      video.dispatchEvent(touchEvent('touchend', [], [to]))
    },
    fire: (type: string, touches: Touch[], changedTouches: Touch[] = touches) => {
      video.dispatchEvent(touchEvent(type, touches, changedTouches))
    },
    restore: () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      }
    },
  }
}

const readout = (page: ReturnType<typeof fullscreenPlayer>) => {
  const hud = page.document.getElementById('pk-gesture-hud')!
  const fill = hud.querySelector<HTMLElement>('.ng-fill')!
  return {
    className: hud.className,
    icon: hud.querySelector('.ng-icon')!.textContent,
    value: hud.querySelector('.ng-percent')!.textContent,
    fill: `${fill.style.getPropertyValue('height')}|${fill.style.getPropertyValue('width')}`,
  }
}

describe('fullscreen gestures', () => {
  const styles: GestureHudStyle[] = [...gestureHudStyles]
  test.each(styles)('a swipe down near the top of the left zone lowers the brightness (readout %s)', (style) => {
    const page = fullscreenPlayer()
    try {
      page.settings.gestureHud = style
      // 40 px from the top: inside the band that used to hand the touch back
      // to the player, which read the swipe down as leaving fullscreen.
      page.swipe({ identifier: 1, clientX: 100, clientY: 40 }, { identifier: 1, clientX: 102, clientY: 50 })

      expect(page.setBrightness).toHaveBeenCalledTimes(1)
      expect(page.setBrightness.mock.calls[0]![1]).toBeGreaterThan(0.17)
      expect(page.setBrightness.mock.calls[0]![1]).toBeLessThan(0.19)
      expect(page.setVolumeIndex).not.toHaveBeenCalled()

      // The screen sits at 87 % on the slider's scale, the swipe took 20 off it.
      const hud = readout(page)
      expect(hud.className).toBe(`ng-${style} ng-left ng-show`)
      expect(hud.icon).toBe('☀')
      expect(hud.value).toBe(style === 'center' ? '67' : '67%')
      expect(hud.fill).toBe(style === 'top' ? '|67%' : '67%|')
    } finally {
      page.restore()
    }
  })

  test('a swipe up in the right zone raises the volume', () => {
    const page = fullscreenPlayer()
    try {
      page.swipe({ identifier: 1, clientX: 900, clientY: 200 }, { identifier: 1, clientX: 902, clientY: 190 })

      // 15 steps, 10 of them on, and a 10 px swipe at 2x adds a fifth of the range.
      expect(page.setVolumeIndex).toHaveBeenCalledTimes(1)
      expect(page.setVolumeIndex.mock.calls[0]![1]).toBe(13)
      expect(page.setBrightness).not.toHaveBeenCalled()
      const hud = readout(page)
      expect(hud.className).toBe('ng-center ng-right ng-show')
      expect(hud.icon).toBe('♪')
      expect(hud.value).toBe('87')
    } finally {
      page.restore()
    }
  })

  test('the middle and the screen edges belong to the player, not to the gesture', () => {
    const page = fullscreenPlayer()
    try {
      page.swipe({ identifier: 1, clientX: 500, clientY: 200 }, { identifier: 1, clientX: 502, clientY: 100 })
      page.swipe({ identifier: 1, clientX: 100, clientY: 20 }, { identifier: 1, clientX: 102, clientY: 120 })
      page.swipe({ identifier: 1, clientX: 100, clientY: 380 }, { identifier: 1, clientX: 102, clientY: 280 })
      page.swipe({ identifier: 1, clientX: 20, clientY: 200 }, { identifier: 1, clientX: 22, clientY: 100 })

      expect(page.setBrightness).not.toHaveBeenCalled()
      expect(page.setVolumeIndex).not.toHaveBeenCalled()
      expect(page.document.getElementById('pk-gesture-hud')).toBeNull()
    } finally {
      page.restore()
    }
  })
})

// A 1920 x 804 picture on a 1000 x 400 screen: whole, its scale is 1; filling
// the screen, 1000 / (1920 × 400 / 804).
describe('pinch and speed drag', () => {
  type Page = ReturnType<typeof fullscreenPlayer>
  const picture = (page: Page) => {
    const video = page.document.querySelector('video')!
    const box = { x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 400, width: 1000, height: 400 } as DOMRect
    page.document.getElementById('player-container-id')!.getBoundingClientRect = () => box
    // On the real page, the picture's box grows with its scale.
    video.getBoundingClientRect = () => {
      const grown = parseFloat(video.style.getPropertyValue('scale')) || 1
      return { ...box, width: box.width * grown, height: box.height * grown, right: box.right * grown, bottom: box.bottom * grown } as DOMRect
    }
    Object.defineProperties(video, {
      videoWidth: { value: 1920, configurable: true },
      videoHeight: { value: 804, configurable: true },
      playbackRate: { value: 1, writable: true, configurable: true },
    })
    return video
  }
  const touches = (points: [number, number][]): Touch[] =>
    points.map(([clientX, clientY], identifier) => ({ identifier, clientX, clientY }))
  const scale = (video: HTMLElement) => parseFloat(video.style.getPropertyValue('scale'))

  test('a pinch takes the picture from filling the screen back to whole, then spreads it again', () => {
    const page = fullscreenPlayer()
    try {
      page.settings.cadrageV2 = true
      const video = picture(page)
      setCadrageLevel(100)
      page.fire('touchstart', touches([[350, 200], [550, 200]]))
      page.fire('touchmove', touches([[400, 200], [500, 200]]))

      expect(getCadrageLevel()).toBe(0)
      expect(scale(video)).toBe(1)
      const hud = readout(page)
      expect(hud.className).toBe('ng-center ng-left ng-show')
      expect(hud.icon).toBe('')
      expect(hud.value).toBe('0%')
      expect(hud.fill).toBe('0%|')

      // One finger lifted: the player gets nothing until the other lifts too.
      page.fire('touchend', touches([[400, 200]]), touches([[500, 200]]))
      page.fire('touchmove', touches([[200, 200]]))
      expect(getCadrageLevel()).toBe(0)
      page.fire('touchend', [], touches([[200, 200]]))

      page.fire('touchstart', touches([[450, 200], [550, 200]]))
      page.fire('touchmove', touches([[400, 200], [600, 200]]))
      expect(getCadrageLevel()).toBe(100)
      expect(scale(video)).toBeCloseTo(1.046875, 6)
      page.fire('touchend', [], touches([[400, 200], [600, 200]]))
    } finally {
      page.restore()
    }
  })

  test('a sideways drag in the middle sets speeds between the presets', () => {
    const page = fullscreenPlayer()
    try {
      const video = picture(page)
      page.fire('touchstart', touches([[400, 200]]))
      page.fire('touchmove', touches([[420, 202]]))
      expect(page.setPlaybackRate).not.toHaveBeenCalled()
      page.fire('touchmove', touches([[430, 203]]))
      page.fire('touchmove', touches([[437, 204]]))
      page.fire('touchend', [], touches([[437, 204]]))

      expect(page.setPlaybackRate.mock.calls.map((call) => call[0])).toEqual([1.01, 1.03])
      expect(video.playbackRate).toBe(1.03)
      const hud = readout(page)
      expect(hud.className).toBe('ng-center ng-left ng-show')
      expect(hud.value).toBe('1,03×')
      expect(hud.fill).toBe('3%|')
    } finally {
      page.restore()
    }
  })

  test('a finger that moves once the hold has fired ends the 2×, and the swipe goes on', () => {
    jest.useFakeTimers()
    const page = fullscreenPlayer()
    try {
      const video = picture(page)
      // Even if the finger stops mid-swipe, it must never start the hold.
      page.fire('touchstart', touches([[100, 200]]))
      page.fire('touchmove', touches([[100, 207]]))
      jest.advanceTimersByTime(850)
      expect(video.playbackRate).toBe(1)
      page.fire('touchend', [], touches([[100, 207]]))
      page.setBrightness.mockClear()

      // In the brightness zone: the hold fires, then the finger goes up.
      page.fire('touchstart', touches([[100, 200]]))
      jest.advanceTimersByTime(850)
      expect(video.playbackRate).toBe(2)
      page.fire('touchmove', touches([[100, 193]]))
      expect(video.playbackRate).toBe(1)
      expect(page.setBrightness).toHaveBeenCalledTimes(1)
      page.fire('touchend', [], touches([[100, 193]]))

      // In the middle: the hold fires, then the finger slides right.
      page.setPlaybackRate.mockClear()
      page.fire('touchstart', touches([[500, 200]]))
      jest.advanceTimersByTime(850)
      expect(video.playbackRate).toBe(2)
      page.fire('touchmove', touches([[600, 203]]))
      expect(video.playbackRate).toBe(1.16)
      expect(page.setPlaybackRate.mock.calls.map((call) => call[0])).toEqual([1.16])
      page.fire('touchend', [], touches([[600, 203]]))

      // A finger that rests, then lifts without moving: the 2× lasts until it lifts.
      video.playbackRate = 1
      page.fire('touchstart', touches([[500, 200]]))
      jest.advanceTimersByTime(850)
      page.fire('touchend', [], touches([[500, 200]]))
      expect(video.playbackRate).toBe(1)
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test('a drag on the timeline is the player’s: it never slides the speed nor starts a swipe', () => {
    const page = fullscreenPlayer()
    try {
      const video = picture(page)
      // The mobile player mounts its timeline beside the control bars, as a
      // role="slider" inside a yt-progress-bar host.
      const slider = page.document.querySelector('[role="slider"]')!
      page.document.elementFromPoint = () => slider
      const timeline = (type: string, held: [number, number][], lifted: [number, number][] = held) => {
        const event = new window.Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
        const active = touches(held).map((touch) => ({ ...touch, target: slider }))
        Object.defineProperty(event, 'touches', { value: active })
        Object.defineProperty(event, 'changedTouches', { value: touches(lifted) })
        Object.defineProperty(event, 'composedPath', {
          value: () => [slider, slider.parentElement!, slider.parentElement!.parentElement!],
        })
        slider.dispatchEvent(event)
        return event
      }

      // Sideways: a scrub, not the speed drag.
      timeline('touchstart', [[400, 360]])
      timeline('touchmove', [[430, 360]])
      const end = timeline('touchend', [], [[430, 360]])
      expect(page.setPlaybackRate).not.toHaveBeenCalled()
      expect(video.playbackRate).toBe(1)
      // The whole sequence is left to the player.
      expect(end.defaultPrevented).toBe(false)

      // Straight up in the brightness zone: still the player's.
      timeline('touchstart', [[100, 360]])
      timeline('touchmove', [[100, 300]])
      timeline('touchend', [], [[100, 300]])
      expect(page.setBrightness).not.toHaveBeenCalled()
      expect(page.document.getElementById('pk-gesture-hud')).toBeNull()
    } finally {
      page.restore()
    }
  })

  test('the player keeps a drag that heads up or down, starts in a side zone or on a screen edge', () => {
    const page = fullscreenPlayer()
    try {
      picture(page)
      page.swipe({ identifier: 1, clientX: 500, clientY: 200 }, { identifier: 1, clientX: 502, clientY: 260 })
      page.swipe({ identifier: 1, clientX: 900, clientY: 200 }, { identifier: 1, clientX: 980, clientY: 204 })
      page.swipe({ identifier: 1, clientX: 60, clientY: 20 }, { identifier: 1, clientX: 160, clientY: 22 })

      expect(page.setPlaybackRate).not.toHaveBeenCalled()
    } finally {
      page.restore()
    }
  })

  test('two fingers end a hold at 2× and never slide the speed', () => {
    jest.useFakeTimers()
    const page = fullscreenPlayer()
    try {
      page.settings.cadrageV2 = true
      const video = picture(page)
      // One finger held still runs the player at 2× after the hold delay.
      page.fire('touchstart', touches([[500, 200]]))
      jest.advanceTimersByTime(850)
      expect(video.playbackRate).toBe(2)
      // The second finger landing ends the hold at once: a pinch is never 2×.
      page.fire('touchstart', touches([[500, 200], [700, 200]]))
      expect(video.playbackRate).toBe(1)
      page.fire('touchmove', touches([[450, 200], [750, 200]]))
      expect(video.playbackRate).toBe(1)
      expect(page.setPlaybackRate).not.toHaveBeenCalled()
      page.fire('touchend', [], touches([[450, 200], [750, 200]]))
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test('a staggered pinch cancels the page’s first touch and keeps the original playback speed until both lift', () => {
    jest.useFakeTimers()
    const page = fullscreenPlayer()
    try {
      page.settings.cadrageV2 = true
      const video = picture(page)
      video.playbackRate = 1.35
      let timer: ReturnType<typeof setTimeout>
      const writes: number[] = []
      // The page starts a separate timer on the first finger.
      video.addEventListener('touchstart', (event) => {
        if ((event as TouchEvent).touches.length !== 1) return
        timer = setTimeout(() => { writes.push(2); video.playbackRate = 2 }, 550)
      })
      video.addEventListener('touchcancel', () => clearTimeout(timer))
      page.fire('touchstart', touches([[500, 140]]))
      jest.advanceTimersByTime(510)
      const contextMenu = new window.Event('contextmenu', { bubbles: true, cancelable: true })
      video.dispatchEvent(contextMenu)
      expect(contextMenu.defaultPrevented).toBe(true)
      expect(video.playbackRate).toBe(1.35)
      page.fire('touchstart', touches([[500, 140], [500, 240]]))
      jest.advanceTimersByTime(350)
      expect(writes).toEqual([])
      page.fire('touchmove', touches([[500, 90], [500, 290]]))
      expect(getCadrageLevel()).toBe(100)
      expect(video.playbackRate).toBe(1.35)

      page.fire('touchend', touches([[500, 90]]), touches([[500, 290]]))
      // A late media event must not leak the page's temporary 2× into settings.
      video.playbackRate = 2
      video.dispatchEvent(new window.Event('ratechange', { bubbles: true }))
      expect(video.playbackRate).toBe(1.35)
      page.fire('touchend', [], touches([[500, 90]]))
      expect(video.playbackRate).toBe(1.35)
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test('without the framing option, a pinch changes nothing', () => {
    const page = fullscreenPlayer()
    try {
      const video = picture(page)
      const before = video.style.getPropertyValue('scale')
      page.fire('touchstart', touches([[350, 200], [550, 200]]))
      page.fire('touchmove', touches([[250, 200], [650, 200]]))
      page.fire('touchend', [], touches([[250, 200], [650, 200]]))

      expect(video.style.getPropertyValue('scale')).toBe(before)
      expect(page.document.getElementById('pk-gesture-hud')).toBeNull()
    } finally {
      page.restore()
    }
  })
})
