import { describe, expect, jest, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'

// A site's own player: the video in a box, with a control over the picture.
const script = readFileSync(
  new URL('../android/src/main/assets/extensions/pktube-video-detector/detect-video.js', import.meta.url),
  'utf8',
)
const PAGE = `
  <html><head></head><body>
    <div id="player"><div id="box"><video src="/movie.mp4"></video></div><button id="play">Play</button></div>
  </body></html>
`

type Point = [number, number]
type Touch = { identifier: number; clientX: number; clientY: number }
type Command = { action: string; value: number }

// linkedom keeps a style's values but not its priorities.
Object.getPrototypeOf(parseHTML('<p></p>').document.querySelector('p')!.style).getPropertyPriority = () => ''

function sitePlayer() {
  const posted: Record<string, unknown>[] = []
  const commands: ((message: Command) => void)[] = []
  const disconnects: (() => void)[] = []
  // What the native side of the extension is: one port per video.
  const port = {
    postMessage: (message: string) => { posted.push(JSON.parse(message)) },
    onMessage: { addListener: (listener: (message: Command) => void) => { commands.push(listener) } },
    onDisconnect: { addListener: (listener: () => void) => { disconnects.push(listener) } },
    disconnect: () => {},
  }
  const dom = parseHTML(PAGE)
  const { window: win, document } = dom
  const player = document.getElementById('player')!
  const box = document.getElementById('box')!
  const button = document.getElementById('play')!
  const video = document.querySelector('video')!
  const rect = { x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 400, width: 1000, height: 400 } as DOMRect
  player.getBoundingClientRect = () => rect
  video.getBoundingClientRect = () => rect
  // What the page's DOM reflects from the markup.
  Object.defineProperties(video, {
    src: { value: '/movie.mp4', configurable: true },
    videoWidth: { value: 1920, configurable: true },
    videoHeight: { value: 804, configurable: true },
    playbackRate: { value: 1, writable: true, configurable: true },
    buffered: { value: { length: 0 }, configurable: true },
  })
  document.documentElement.lang = 'en'
  document.elementFromPoint = () => video
  Object.defineProperty(document, 'fullscreenElement', { value: undefined, configurable: true, writable: true })
  // The page script reads these as bare globals.
  const globals: Record<string, unknown> = {
    window: win,
    document,
    Element: dom.Element,
    // linkedom gives a video the class of any element.
    HTMLVideoElement: dom.HTMLElement,
    MutationObserver: dom.MutationObserver,
    location: { href: 'https://site.test/watch/7', hostname: 'site.test' },
    browser: { runtime: { connectNative: () => port, sendNativeMessage: () => undefined } },
  }
  const previous = Object.entries(globals).map(([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  new Function(script)()
  const fire = (type: string, touches: Touch[], changedTouches: Touch[] = touches) => {
    const event = new win.Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'touches', { value: touches })
    Object.defineProperty(event, 'changedTouches', { value: changedTouches })
    Object.defineProperty(event, 'composedPath', { value: () => [video] })
    // The event lands where the finger does, as on the real page.
    const landed = document.elementFromPoint(touches[0]?.clientX ?? 0, touches[0]?.clientY ?? 0)
    ;(landed ?? video).dispatchEvent(event)
  }
  return {
    posted,
    commands,
    video,
    box,
    player,
    fire,
    fullscreen: (element: Element | undefined) => {
      Object.defineProperty(document, 'fullscreenElement', { value: element, configurable: true, writable: true })
      document.dispatchEvent(new win.Event('fullscreenchange'))
    },
    landOn: (element: Element) => { document.elementFromPoint = () => element },
    restore: () => {
      for (const disconnect of disconnects) disconnect()
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      }
    },
  }
}

const touches = (points: Point[]): Touch[] => points.map(([clientX, clientY], identifier) => ({ identifier, clientX, clientY }))
const style = (element: Element, property: string) => (element as HTMLElement).style.getPropertyValue(property)
const scaleOf = (video: Element) => parseFloat(style(video, 'scale'))
// A 1000 x 400 box for a 1920 x 804 picture: filling the screen scales it by
// 1000 / 1920 over 400 / 804.
const FILL = (1000 / 1920) / (400 / 804)
const fitMessages = (page: ReturnType<typeof sitePlayer>) =>
  page.posted.filter((message) => message.kind === 'fit')

describe('site player gestures', () => {
  test('a pinch spreads the picture from whole to filling the screen; the app and fullscreen exit follow', () => {
    const page = sitePlayer()
    try {
      page.fullscreen(page.player)
      // Pinching the picture must not zoom the page.
      expect(style(page.video, 'touch-action')).toBe('none')
      page.commands[0]!({ action: 'resize', value: 0 })
      expect(style(page.video, 'object-fit')).toBe('contain')

      page.fire('touchstart', touches([[400, 200], [600, 200]]))
      page.fire('touchmove', touches([[300, 200], [700, 200]]))
      expect(scaleOf(page.video)).toBeCloseTo(FILL, 5)
      expect(style(page.box, 'overflow')).toBe('visible')
      expect(page.player.ownerDocument.querySelector('#pk-gesture-hud .ng-percent')!.textContent).toBe('100%')
      page.fire('touchend', [], touches([[300, 200], [700, 200]]))

      // An ended pinch settles in the app's own display mode, which the app is told.
      expect(style(page.video, 'object-fit')).toBe('cover')
      expect(style(page.video, 'scale')).toBe('')
      expect(fitMessages(page)).toEqual([{ kind: 'fit', fit: 1 }])
      // What the app sends back changes nothing.
      page.commands[0]!({ action: 'resize', value: 1 })
      expect(style(page.video, 'object-fit')).toBe('cover')

      page.fullscreen(undefined)
      expect(style(page.video, 'touch-action')).toBe('')
      expect(style(page.box, 'overflow')).toBe('')
      expect(style(page.video, 'object-fit')).toBe('cover')
      expect(page.posted).toContainEqual({ kind: 'fullscreen-exit' })
    } finally {
      page.restore()
    }
  })

  test('a pinch that closes takes a filled picture back to whole', () => {
    const page = sitePlayer()
    try {
      page.fullscreen(page.player)
      page.commands[0]!({ action: 'resize', value: 1 })
      expect(style(page.video, 'object-fit')).toBe('cover')

      page.fire('touchstart', touches([[300, 200], [700, 200]]))
      page.fire('touchmove', touches([[400, 200], [600, 200]]))
      page.fire('touchend', [], touches([[400, 200], [600, 200]]))

      expect(style(page.video, 'object-fit')).toBe('contain')
      expect(fitMessages(page)).toEqual([{ kind: 'fit', fit: 0 }])
    } finally {
      page.restore()
    }
  })

  test('a pinch that stops between whole and filled keeps its level; a sideways drag steps the speed', () => {
    const page = sitePlayer()
    try {
      page.fullscreen(page.player)
      page.commands[0]!({ action: 'resize', value: 0 })

      page.fire('touchstart', touches([[400, 200], [600, 200]]))
      page.fire('touchmove', touches([[350, 200], [650, 200]]))
      page.fire('touchend', [], touches([[350, 200], [650, 200]]))
      // Spreading the fingers from 200 to 300 px: 58.5 of the range.
      expect(scaleOf(page.video)).toBeCloseTo(1 + (FILL - 1) * 0.585, 4)
      expect(fitMessages(page)).toEqual([])

      page.fire('touchstart', touches([[400, 200]]))
      page.fire('touchmove', touches([[430, 201]]))
      expect(page.video.playbackRate).toBe(1.01)
      page.fire('touchmove', touches([[437, 201]]))
      expect(page.video.playbackRate).toBe(1.03)
      expect(page.player.ownerDocument.querySelector('#pk-gesture-hud .ng-percent')!.textContent).toBe('1.03×')
      page.fire('touchend', [], touches([[437, 201]]))
      // The release of a gesture must not click the page's player.
      const click = new (page.player.ownerDocument.defaultView!.Event)('click', { bubbles: true, cancelable: true })
      page.video.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
    } finally {
      page.restore()
    }
  })

  test('a second finger ends the hold at 2× and never turns it into a speed', () => {
    jest.useFakeTimers()
    const page = sitePlayer()
    try {
      Object.defineProperty(page.video, 'paused', { value: false, writable: true, configurable: true })
      page.fire('touchstart', touches([[400, 200]]))
      jest.advanceTimersByTime(510)
      const menu = new (page.player.ownerDocument.defaultView!.Event)('contextmenu', { bubbles: true, cancelable: true })
      page.video.dispatchEvent(menu)
      expect(menu.defaultPrevented).toBe(true)
      jest.advanceTimersByTime(340)
      expect(page.video.playbackRate).toBe(2)
      // The second finger lands away from the video: the hold ends, no speed change.
      page.landOn(page.player.querySelector('button')!)
      page.fire('touchstart', touches([[400, 200], [700, 200]]))
      expect(page.video.playbackRate).toBe(1)
      page.fire('touchmove', touches([[500, 200], [600, 200]]))
      expect(page.video.playbackRate).toBe(1)
      page.fire('touchend', [], touches([[500, 200], [600, 200]]))
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test('a slow second finger prevents the 2× and protects the speed through the end of the pinch', () => {
    jest.useFakeTimers()
    const page = sitePlayer()
    try {
      page.fullscreen(page.player)
      page.video.playbackRate = 1.35
      page.fire('touchstart', touches([[500, 140]]))
      jest.advanceTimersByTime(510)
      expect(page.video.playbackRate).toBe(1.35)
      page.fire('touchstart', touches([[500, 140], [500, 240]]))
      jest.advanceTimersByTime(350)
      page.fire('touchmove', touches([[500, 90], [500, 290]]))
      expect(scaleOf(page.video)).toBeCloseTo(FILL, 5)
      expect(page.video.playbackRate).toBe(1.35)
      page.fire('touchend', touches([[500, 90]]), touches([[500, 290]]))
      page.video.playbackRate = 2
      page.video.dispatchEvent(new (page.player.ownerDocument.defaultView!.Event)('ratechange', { bubbles: true }))
      expect(page.video.playbackRate).toBe(1.35)
      page.fire('touchend', [], touches([[500, 90]]))
      expect(page.video.playbackRate).toBe(1.35)
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test('a finger that moves once the hold has fired ends the 2×, and the swipe goes on to the page', () => {
    jest.useFakeTimers()
    const page = sitePlayer()
    try {
      Object.defineProperty(page.video, 'paused', { value: false, writable: true, configurable: true })
      page.fire('touchstart', touches([[400, 200]]))
      page.fire('touchmove', touches([[400, 207]]))
      jest.advanceTimersByTime(850)
      expect(page.video.playbackRate).toBe(1)
      page.fire('touchend', [], touches([[400, 207]]))

      const reached: string[] = []
      page.player.ownerDocument.addEventListener('touchmove', () => reached.push('page'))
      page.fire('touchstart', touches([[400, 200]]))
      jest.advanceTimersByTime(850)
      expect(page.video.playbackRate).toBe(2)
      // A move while the hold is on: the hold keeps the touch to itself.
      page.fire('touchmove', touches([[402, 204]]))
      expect(page.video.playbackRate).toBe(2)
      page.fire('touchmove', touches([[400, 207]]))
      expect(page.video.playbackRate).toBe(1)
      expect(reached).toEqual(['page'])
      page.fire('touchend', [], touches([[400, 207]]))
    } finally {
      jest.useRealTimers()
      page.restore()
    }
  })

  test("a drag that starts on a control or heads up or down is the page's", () => {
    const page = sitePlayer()
    try {
      page.fullscreen(page.player)
      page.commands[0]!({ action: 'resize', value: 0 })

      page.landOn(page.player.querySelector('button')!)
      page.fire('touchstart', touches([[400, 200]]))
      page.fire('touchmove', touches([[500, 200]]))
      page.fire('touchend', [], touches([[500, 200]]))
      page.landOn(page.video)
      page.fire('touchstart', touches([[400, 200]]))
      page.fire('touchmove', touches([[402, 260]]))
      page.fire('touchmove', touches([[500, 260]]))
      page.fire('touchend', [], touches([[500, 260]]))

      expect(page.video.playbackRate).toBe(1)
      expect(page.player.ownerDocument.querySelector('#pk-gesture-hud')).toBeNull()
    } finally {
      page.restore()
    }
  })
})
