import { describe, expect, mock, test } from 'bun:test'
import { parseHTML } from 'linkedom'
import { gestureHudStyles, type GestureHudStyle } from '../lib/gesture-zones'
import { installGesturesV9 } from './gestures-v9'

// The fullscreen YouTube player: a 1000 x 400 screen, the left zone for
// brightness and the right one for volume.
const PAGE = `
  <html>
    <head></head>
    <body>
      <div id="player-container-id">
        <div id="movie_player">
          <div class="html5-video-container"><video></video></div>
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
  }
  const setBrightness = mock((_token: string, _value: number) => {})
  const setVolumeIndex = mock((_token: string, _index: number) => {})
  // The window linkedom hands out is a proxy over the real global object, so
  // the page's own globals go through its second argument: set on the proxy,
  // they would leak into every other test file.
  const dom = parseHTML(PAGE, {
    isAndroid: true,
    NouTubeToken: 'main-frame',
    NouTube: { getSettings: () => settings },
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
    HTMLVideoElement: dom.HTMLVideoElement,
    localStorage: { getItem: () => null, setItem: () => {} },
    innerWidth: 1000,
    innerHeight: 400,
  }
  for (const name of GLOBALS) {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true })
  }

  // The gestures start off, so that turning them on installs their listeners
  // on this page's own window.
  installGesturesV9()
  settings.gesturesV9 = true
  win.dispatchEvent(new win.Event('noutube:settings'))

  const video = document.querySelector('video')!
  const touchEvent = (type: string, touches: Touch[], changedTouches = touches) => {
    const event = new win.Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
    Object.defineProperty(event, 'touches', { value: touches })
    Object.defineProperty(event, 'changedTouches', { value: changedTouches })
    Object.defineProperty(event, 'composedPath', { value: () => [video] })
    return event
  }
  return {
    document,
    settings,
    setBrightness,
    setVolumeIndex,
    swipe: (from: Touch, to: Touch) => {
      video.dispatchEvent(touchEvent('touchstart', [from]))
      video.dispatchEvent(touchEvent('touchmove', [to]))
      video.dispatchEvent(touchEvent('touchend', [], [to]))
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
