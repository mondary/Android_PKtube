import {
  GESTURE_EDGE_X_PX,
  GESTURE_EDGE_Y_PX,
  GESTURE_START_PX,
  GESTURE_VERTICAL_DOMINANCE,
  PLAYER_TIMELINE_SELECTOR,
  gestureSeekSeconds,
  gestureTargetAt,
  gestureValueDelta,
  isGestureDrag,
  sanitizeGestureHud,
  sanitizeGestureSensitivity,
  sanitizeGestureZones,
  type GestureHudStyle,
  type GestureKind,
  type GestureSide,
} from '../lib/gesture-zones'
import { createLongPressSpeedController } from '../lib/long-press-speed'
import { createPinchZoom, formatSpeed, isSpeedDrag, speedDragRate, speedLevel } from '../lib/player-gestures'
import { cadrageEnabled, getCadrageLevel, setCadrageLevel } from './cadrage-v2'

const HUD_ID = 'pk-gesture-hud'
const HUD_CSS_ID = 'pk-gesture-hud-css'
const SETTINGS_EVENT = 'noutube:settings'

// What a touch on the picture stays clear of: YouTube's controls, PKTube's
// toolbar and panels.
const CONTROLS =
  'button,a,input,select,textarea,[role="button"],[data-nou-toolbar],' +
  '#_nou_fs_panel,#_nou_lock_overlay,.player-controls-top,.player-controls-bottom,' +
  '.ytp-chrome-top,.ytp-chrome-bottom'
const ON_CONTROLS = `${PLAYER_TIMELINE_SELECTOR},${CONTROLS}`

let installed = false
let gesture: any = null
let pointer: number | null = null
let hud: HTMLElement | null = null
let hideJob: any = 0
let lastTap: any = null
// Consecutive double-taps on the same side add up (+10, +20, +30...), so the
// jump follows the number of taps instead of restarting from a position the
// player has not reached yet.
let seekBurst: { side: GestureSide; at: number; target: number; count: number } | null = null
let blockClick: any = null
let heldVideo: HTMLVideoElement | null = null
let holdStart = { x: 0, y: 0 }
let suppressHoldClickUntil = 0
// A pinch resizes the picture; a sideways drag in the middle changes the speed.
let pinch: { side: GestureSide; video: HTMLVideoElement; rate: number } | null = null
let drag: { id: number; x: number; y: number; active: boolean; from: number; side: GestureSide } | null = null
let primary: PointerEvent | null = null
let firstTouch: { touch: Touch; video: HTMLVideoElement; rate: number } | null = null
let pageCancel: Event | null = null
const pinchZoom = createPinchZoom()
const holdSpeed = createLongPressSpeedController((rate) => {
  if (!heldVideo?.isConnected) return
  ;(heldVideo as any).__nouTemporaryHoldRate = rate === 2
  heldVideo.playbackRate = rate
})

const settings = () => (window.NouTube?.getSettings?.() as any) || {}
const enabled = () => settings().gesturesV9 === true
const zones = () => sanitizeGestureZones(settings())
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const fs = () => document.fullscreenElement || (document as any).webkitFullscreenElement
const player = () => document.getElementById('movie_player')
const video = () => player()?.querySelector('video') || document.querySelector('video')
const api = () => (window as any).NouTubeI
const token = () => (window as any).NouTubeToken || ''

function toNative(pct: number) {
  const g = clamp(pct / 100, 0, 1)
  const n = g <= 0.5 ? (g / 0.5) ** 2 : Math.exp((g - 0.55991073) / 0.17883277) + 0.28466892
  return clamp(n / 12, 0.01, 1)
}

function toPercent(value: number) {
  const n = clamp(value, 0, 1) * 12
  return Math.round(
    clamp(
      n <= 1
        ? 0.5 * Math.sqrt(n)
        : 0.17883277 * Math.log(n - 0.28466892) + 0.55991073,
      0,
      1,
    ) * 100,
  )
}

function getBrightness() {
  try {
    const n = api()?.getBrightness?.(token())
    if (typeof n === 'number' && n >= 0) return toPercent(n)
  } catch {}
  const saved = Number(localStorage.getItem('nou:brightness'))
  return Number.isFinite(saved) && saved > 0 ? clamp(saved, 0, 100) : 50
}

// The readout of a gesture, in the three places the settings offer. The square
// and the side columns mirror the stream player's, so both players read alike.
const HUD_CSS = `
#pk-gesture-hud{position:absolute!important;z-index:2147483647!important;pointer-events:none!important;
  display:flex!important;align-items:center!important;margin:0!important;border:0!important;
  box-shadow:none!important;color:#fff!important;font-family:Arial,Helvetica,sans-serif!important;
  font-style:normal!important;font-weight:400!important;line-height:normal!important;
  letter-spacing:0!important;text-transform:none!important;white-space:nowrap!important;
  visibility:hidden!important;opacity:0!important}
#pk-gesture-hud.ng-show{visibility:visible!important;opacity:1!important}
#pk-gesture-hud .ng-icon,#pk-gesture-hud .ng-percent{flex:0 0 auto!important}
#pk-gesture-hud .ng-fill{position:absolute!important;background:rgba(255,255,255,.98)!important}

/* sides: a transparent column beside the finger */
#pk-gesture-hud.ng-sides{top:50%!important;left:38px!important;transform:translateY(-50%)!important;
  width:44px!important;height:76%!important;flex-direction:column!important;justify-content:center!important;
  gap:10px!important;padding:0!important;background:none!important}
#pk-gesture-hud.ng-sides.ng-right{left:auto!important;right:38px!important}
#pk-gesture-hud.ng-sides .ng-icon{font-size:19px!important;line-height:22px!important;text-shadow:0 1px 4px #000!important}
#pk-gesture-hud.ng-sides .ng-percent{font-size:13px!important;font-weight:600!important;
  line-height:16px!important;text-shadow:0 1px 4px #000!important}
#pk-gesture-hud.ng-sides .ng-rail{position:relative!important;flex:1!important;width:6px!important;
  min-height:0!important;border-radius:20px!important;background:rgba(255,255,255,.3)!important;
  overflow:hidden!important}
#pk-gesture-hud.ng-sides .ng-fill{left:0!important;right:0!important;bottom:0!important;border-radius:20px!important}

/* center: the stream player's square */
#pk-gesture-hud.ng-center{top:50%!important;left:50%!important;transform:translate(-50%,-50%)!important;
  flex-direction:row!important;gap:20px!important;padding:18px 26px!important;border-radius:18px!important;
  background:rgba(0,0,0,.8)!important}
#pk-gesture-hud.ng-center .ng-icon{font-size:24px!important;line-height:28px!important}
#pk-gesture-hud.ng-center .ng-percent{font-size:24px!important;font-weight:700!important;
  line-height:28px!important;padding:0 18px!important}
#pk-gesture-hud.ng-center .ng-rail{position:relative!important;width:6px!important;height:110px!important;
  border-radius:4px!important;background:rgba(255,255,255,.35)!important;overflow:hidden!important}
#pk-gesture-hud.ng-center .ng-fill{left:0!important;right:0!important;bottom:0!important}

/* top: a pill right under the player's toolbar */
#pk-gesture-hud.ng-top{top:calc(9% + 58px)!important;left:50%!important;transform:translateX(-50%)!important;
  flex-direction:row!important;gap:12px!important;padding:12px 18px!important;border-radius:18px!important;
  background:rgba(0,0,0,.8)!important}
#pk-gesture-hud.ng-top .ng-icon{font-size:20px!important;line-height:22px!important}
#pk-gesture-hud.ng-top .ng-rail{order:2!important;position:relative!important;width:150px!important;
  height:6px!important;border-radius:3px!important;background:rgba(255,255,255,.35)!important;
  overflow:hidden!important}
#pk-gesture-hud.ng-top .ng-percent{order:3!important;font-size:15px!important;font-weight:700!important;
  line-height:18px!important;min-width:40px!important}
#pk-gesture-hud.ng-top .ng-fill{left:0!important;top:0!important;bottom:0!important;border-radius:3px!important}
`

function makeHud() {
  const root = fs()
  if (!root) return null
  if (hud?.isConnected && root.contains(hud)) return hud
  if (!document.getElementById(HUD_CSS_ID)) {
    const style = document.createElement('style')
    style.id = HUD_CSS_ID
    style.textContent = HUD_CSS
    ;(document.head || document.documentElement).appendChild(style)
  }
  hud = document.createElement('div')
  hud.id = HUD_ID
  const icon = document.createElement('div')
  icon.className = 'ng-icon'
  const percent = document.createElement('div')
  percent.className = 'ng-percent'
  const rail = document.createElement('div')
  rail.className = 'ng-rail'
  const fill = document.createElement('div')
  fill.className = 'ng-fill'
  rail.appendChild(fill)
  hud.append(icon, percent, rail)
  root.appendChild(hud)
  return hud
}

// The readout of any gesture: an icon, a value and the level on the gauge.
// The square shows the bare number, as the stream player's square does.
function paintReadout(icon: string, value: string, pct: number, side: GestureSide, style: GestureHudStyle) {
  const el = makeHud()
  if (!el) return
  const level = Math.round(clamp(pct, 0, 100))
  el.className = `ng-${style} ng-${side} ng-show`
  const iconElement = el.querySelector<HTMLElement>('.ng-icon')!
  iconElement.textContent = icon
  iconElement.style.display = icon ? '' : 'none'
  el.querySelector<HTMLElement>('.ng-percent')!.textContent = value
  const fill = el.querySelector<HTMLElement>('.ng-fill')!
  fill.style.removeProperty(style === 'top' ? 'height' : 'width')
  fill.style.setProperty(style === 'top' ? 'width' : 'height', `${level}%`)
  clearTimeout(hideJob)
}

function hide() {
  clearTimeout(hideJob)
  hideJob = setTimeout(() => hud?.classList.remove('ng-show'), 1000)
}

function zone(x: number, y: number, target: EventTarget | null) {
  const root = fs()
  const a = api()
  if (!root || !a || !token() || !(target instanceof Node) || !root.contains(target)) return null
  if (target instanceof Element && target.closest(ON_CONTROLS)) return null
  if (document.getElementById('_nou_fs_panel') || document.getElementById('_nou_lock_overlay')) return null
  const hit = gestureTargetAt(x, y, innerWidth, innerHeight, zones())
  if (!hit) return null
  if (hit.kind === 'brightness' && typeof a.setBrightness !== 'function') return null
  if (hit.kind === 'volume' && typeof a.setVolumeIndex !== 'function') return null
  return hit
}

// A touch on the picture itself, clear of the controls and of PKTube's panels.
// A control the size of the whole picture (a paused player's play overlay) is
// the picture: the player is happy to have it back on a pinch.
function onPicture(x: number, y: number): boolean {
  const root = fs()
  const target = document.elementFromPoint(x, y)
  if (!root || !(target instanceof Element) || !root.contains(target)) return false
  // The timeline is never the picture, however tall its touch target.
  if (target.closest(PLAYER_TIMELINE_SELECTOR)) return false
  if (target.closest(CONTROLS)) {
    const box = target.getBoundingClientRect()
    const screen = root.getBoundingClientRect()
    if (box.width < screen.width * 0.35 || box.height < screen.height * 0.35) return false
  }
  if (document.getElementById('_nou_fs_panel') || document.getElementById('_nou_lock_overlay')) return false
  return true
}

// Where a touch may start the speed drag: the middle of the picture (a side
// zone set to none counts), away from the screen edges Android keeps for itself.
function freeAt(x: number, y: number): GestureSide | null {
  if (y < GESTURE_EDGE_Y_PX || y > innerHeight - GESTURE_EDGE_Y_PX) return null
  if (x < GESTURE_EDGE_X_PX || x > innerWidth - GESTURE_EDGE_X_PX) return null
  if (!onPicture(x, y)) return null
  if (enabled() && zone(x, y, document.elementFromPoint(x, y))) return null
  return x < innerWidth / 2 ? 'left' : 'right'
}

function holdTarget(event: TouchEvent) {
  const path = event.composedPath()
  if (path.some((node) => node instanceof Element && node.matches(ON_CONTROLS))) return null
  const direct = path.find((node): node is HTMLVideoElement => node instanceof HTMLVideoElement)
  if (direct) return direct
  const target = event.target
  return target instanceof Element && target.closest('.html5-video-container') ? video() as HTMLVideoElement | null : null
}

function onHoldTouchStart(event: TouchEvent) {
  if (event.touches.length !== 1) return
  const target = holdTarget(event)
  if (!target || target.paused || target.ended) return
  holdSpeed.cancel()
  heldVideo = null
  heldVideo = target
  holdStart = { x: event.touches[0].clientX, y: event.touches[0].clientY }
  holdSpeed.start(target.playbackRate)
}

function onHoldTouchMove(event: TouchEvent) {
  if (!heldVideo) return
  // A finger that moves is a swipe starting: the hold ends at once, fired or
  // not, and the swipe goes on as if no finger had rested.
  const touch = event.touches[0]!
  if (Math.hypot(touch.clientX - holdStart.x, touch.clientY - holdStart.y) >= GESTURE_START_PX) {
    if (holdSpeed.active) suppressHoldClickUntil = Date.now() + 350
    holdSpeed.cancel()
    heldVideo = null
    return
  }
  if (holdSpeed.active) {
    if (event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
  }
}

function onHoldTouchEnd(event: TouchEvent) {
  if (!heldVideo) return
  if (holdSpeed.active) {
    if (event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
    suppressHoldClickUntil = Date.now() + 350
  }
  holdSpeed.cancel()
  heldVideo = null
}

function onHoldContextMenu(event: Event) {
  // Android may open its context menu before our single-finger timer expires.
  if (!heldVideo && !pinch) return
  event.preventDefault()
  event.stopImmediatePropagation()
}

function onHoldClick(event: MouseEvent) {
  if (!suppressHoldClickUntil || Date.now() > suppressHoldClickUntil) return
  suppressHoldClickUntil = 0
  event.preventDefault()
  event.stopImmediatePropagation()
}

function paintLevel(kind: GestureKind, pct: number, side: GestureSide, style: GestureHudStyle) {
  const level = Math.round(clamp(pct, 0, 100))
  paintReadout(kind === 'volume' ? '♪' : '☀', style === 'center' ? String(level) : `${level}%`, pct, side, style)
}

function cancelPageInput(target: EventTarget | null, event: Event) {
  pageCancel = event
  try {
    target?.dispatchEvent(event)
  } finally {
    pageCancel = null
  }
}

function startPinch(span: number, side: GestureSide) {
  const v = video()
  if (!v) return false
  gesture = null
  pinchZoom.start(span, getCadrageLevel())
  pinch = { side, video: v, rate: firstTouch?.video === v ? firstTouch.rate : v.playbackRate }

  // The page already saw finger one on the picture. End its input sequence
  // before hiding finger two and its release, or its own hold timer stays armed.
  if (primary && window.PointerEvent) {
    cancelPageInput(primary.target, new window.PointerEvent('pointercancel', {
      bubbles: true, composed: true, pointerId: primary.pointerId, pointerType: 'touch',
      isPrimary: true, clientX: primary.clientX, clientY: primary.clientY,
    }))
  }
  if (firstTouch && window.TouchEvent) {
    cancelPageInput(firstTouch.touch.target, new window.TouchEvent('touchcancel', {
      bubbles: true, composed: true, changedTouches: [firstTouch.touch],
    }))
  }
  keepPinchSpeed()
  return true
}

function keepPinchSpeed(event?: Event) {
  if (!pinch || (event && event.target !== pinch.video) || pinch.video.playbackRate === pinch.rate) return
  // Some players change the media directly despite a cancelled input sequence.
  // Don't let their transient speed reach PKTube's persisted playback rate.
  pinch.video.playbackRate = pinch.rate
  event?.stopImmediatePropagation()
}

function spanOf(e: TouchEvent) {
  return Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)
}

// The browser hands the player pointer events alongside the touches: while a
// pinch or a speed drag is PKTube's, the player must see none of them, or it
// acts on the gesture itself (YouTube leaves fullscreen when it sees a pinch).
function onPointerGesture(event: Event) {
  const e = event as PointerEvent
  if (event === pageCancel || e.pointerType !== 'touch') return
  if (e.type === 'pointerdown' && !e.isPrimary) {
    // A second finger never holds at 2× and never slides the speed: it is a
    // pinch or the page's own gesture, wherever the pinch can start.
    holdSpeed.cancel()
    heldVideo = null
    drag = null
  }
  if (pinch || drag?.active) {
    e.stopImmediatePropagation()
    return
  }
  if (e.type !== 'pointerdown') return
  if (e.isPrimary) {
    primary = e
    return
  }
  // The pinch starts with the second finger: the player never sees it.
  if (!primary || !cadrageEnabled()) return
  if (!onPicture(primary.clientX, primary.clientY) || !onPicture(e.clientX, e.clientY)) return
  if (startPinch(Math.hypot(e.clientX - primary.clientX, e.clientY - primary.clientY),
    primary.clientX + e.clientX < innerWidth ? 'left' : 'right')) e.stopImmediatePropagation()
}

// Two fingers resize the picture over the framing slider's range: whole at
// 0, filling the screen at 100.
function onPictureTouchStart(e: TouchEvent) {
  // Two fingers are a pinch or the page's own gesture: never the hold-to-2×,
  // and never a speed drag, even where the pinch cannot start.
  if (e.touches.length !== 1) {
    holdSpeed.cancel()
    heldVideo = null
    drag = null
  }
  if (pinch) {
    e.stopImmediatePropagation()
    return
  }
  if (
    e.touches.length === 2 && cadrageEnabled() &&
    onPicture(e.touches[0]!.clientX, e.touches[0]!.clientY) && onPicture(e.touches[1]!.clientX, e.touches[1]!.clientY)
  ) {
    if (startPinch(spanOf(e), e.touches[0]!.clientX + e.touches[1]!.clientX < innerWidth ? 'left' : 'right')) {
      e.stopImmediatePropagation()
      return
    }
  }
  drag = null
  if (e.touches.length !== 1) return
  const t = e.touches[0]!
  const v = onPicture(t.clientX, t.clientY) ? video() : null
  firstTouch = v ? { touch: t, video: v, rate: v.playbackRate } : null
  onHoldTouchStart(e)
  const side = freeAt(t.clientX, t.clientY)
  if (!side) return
  const rate = video()?.playbackRate || 1
  drag = { id: t.identifier, x: t.clientX, y: t.clientY, active: false, from: rate, side }
}

function onPictureTouchMove(e: TouchEvent) {
  if (pinch) {
    // Until both fingers lift, the touches stay PKTube's: the player never sees half a pinch.
    if (e.cancelable) e.preventDefault()
    e.stopImmediatePropagation()
    keepPinchSpeed()
    if (e.touches.length < 2) return
    const level = Math.round(pinchZoom.move(spanOf(e)))
    if (level !== getCadrageLevel()) setCadrageLevel(level)
    paintReadout('', `${level}%`, level, pinch.side, sanitizeGestureHud(settings().gestureHud))
    return
  }
  if (e.touches.length !== 1) {
    holdSpeed.cancel()
    heldVideo = null
    drag = null
    return
  }
  onHoldTouchMove(e)
  if (!drag || holdSpeed.active) return
  const t = Array.from(e.touches).find((item) => item.identifier === drag!.id)
  if (!t) {
    drag = null
    return
  }
  const dx = t.clientX - drag.x
  const dy = t.clientY - drag.y
  if (!drag.active) {
    // Up or down belongs to the player: on YouTube, down leaves fullscreen.
    if (isGestureDrag(dx, dy)) {
      drag = null
      return
    }
    if (!isSpeedDrag(dx, dy)) return
    drag.active = true
    holdSpeed.cancel()
    heldVideo = null
  }
  if (e.cancelable) e.preventDefault()
  e.stopImmediatePropagation()
  const rate = speedDragRate(drag.from, dx)
  const v = video()
  if (v && v.playbackRate !== rate) {
    try {
      window.NouTube?.setPlaybackRate?.(rate)
    } catch {}
    v.playbackRate = rate
  }
  paintReadout('', formatSpeed(rate, ','), speedLevel(rate), drag.side, sanitizeGestureHud(settings().gestureHud))
}

function onPictureTouchEnd(e: TouchEvent, cancelled: boolean) {
  if (e === pageCancel) return
  if (!e.touches.length) {
    primary = null
    firstTouch = null
  }
  if (pinch) {
    if (e.cancelable) e.preventDefault()
    e.stopImmediatePropagation()
    if (e.touches.length) return
    keepPinchSpeed()
    pinch = null
    if (!cancelled) suppressHoldClickUntil = Date.now() + 350
    hide()
    return
  }
  onHoldTouchEnd(e)
  if (!drag) return
  const current = drag
  drag = null
  if (!current.active) return
  if (e.cancelable) e.preventDefault()
  e.stopImmediatePropagation()
  if (!cancelled) suppressHoldClickUntil = Date.now() + 350
  hide()
}

function onPointerDown(e: PointerEvent) {
  if (e.pointerType !== 'touch' || !e.isPrimary) return
  if (zone(e.clientX, e.clientY, e.target)) {
    pointer = e.pointerId
    e.stopImmediatePropagation()
  }
}

function onPointerMove(e: PointerEvent) {
  if (pointer !== e.pointerId) return
  e.stopImmediatePropagation()
}

function onPointerEnd(e: PointerEvent) {
  if (pointer !== e.pointerId) return
  e.stopImmediatePropagation()
  pointer = null
}

function onTouchStart(e: TouchEvent) {
  gesture = null
  if (e.touches.length !== 1) return
  const t = e.touches[0]
  const target = zone(t.clientX, t.clientY, e.target)
  if (!target) return
  const { kind, side } = target
  let max = 100
  let current: number
  try {
    if (kind === 'brightness') current = getBrightness()
    else {
      max = Number(api().getVolumeSteps(token()))
      current = Number(api().getVolumeIndex(token()))
    }
  } catch {
    return
  }
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(current)) return
  gesture = {
    id: t.identifier,
    kind,
    side,
    x: t.clientX,
    y: t.clientY,
    initial: current,
    last: current,
    max,
    active: false,
    // Read once per gesture: changing a setting mid-drag must not make the
    // value jump under the finger or move the readout.
    sensitivity: sanitizeGestureSensitivity(settings().gestureSensitivity),
    hud: sanitizeGestureHud(settings().gestureHud),
    rate: (video() as HTMLVideoElement | null)?.playbackRate || 1,
  }
  e.stopImmediatePropagation()
}

function onTouchMove(e: TouchEvent) {
  if (!gesture || !fs()) return
  e.stopImmediatePropagation()
  const t = Array.from(e.touches).find((item) => item.identifier === gesture.id)
  if (!t) return
  const dx = t.clientX - gesture.x
  const dy = t.clientY - gesture.y
  if (!gesture.active) {
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * GESTURE_VERTICAL_DOMINANCE) {
      gesture = null
      return
    }
    if (!isGestureDrag(dx, dy)) return
    holdSpeed.cancel()
    heldVideo = null
    gesture.active = true
    paintLevel(gesture.kind, (gesture.initial / gesture.max) * 100, gesture.side, gesture.hud)
  }
  if (e.cancelable) e.preventDefault()
  const v = video() as HTMLVideoElement | null
  if (gesture.rate !== 2 && v?.playbackRate === 2) {
    try {
      window.NouTube?.setPlaybackRate?.(gesture.rate)
    } catch {}
    if (v) v.playbackRate = gesture.rate
  }
  const delta = gestureValueDelta(gesture.y - t.clientY, innerHeight, gesture.sensitivity)
  const value = Math.round(clamp(gesture.initial + delta * gesture.max, 0, gesture.max))
  if (value === gesture.last) return
  gesture.last = value
  try {
    if (gesture.kind === 'brightness') {
      api().setBrightness(token(), toNative(value))
      localStorage.setItem('nou:brightness', String(value))
    } else {
      api().setVolumeIndex(token(), value)
    }
    paintLevel(gesture.kind, (value / gesture.max) * 100, gesture.side, gesture.hud)
  } catch (err) {
    console.warn('[PKTube gestures]', err)
  }
}

function endGesture(e: TouchEvent, cancelled: boolean) {
  if (!gesture) return
  e.stopImmediatePropagation()
  const t = Array.from(e.changedTouches).find((item) => item.identifier === gesture.id)
  if (gesture.active) {
    if (e.cancelable) e.preventDefault()
    blockClick = {
      x: t?.clientX ?? gesture.x,
      y: t?.clientY ?? gesture.y,
      time: Date.now() + 400,
    }
    lastTap = null
    hide()
  } else if (!cancelled && t) {
    const now = Date.now()
    if (
      lastTap &&
      now - lastTap.time < 320 &&
      lastTap.side === gesture.side &&
      Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 55
    ) {
      if (e.cancelable) e.preventDefault()
      blockClick = { x: t.clientX, y: t.clientY, time: now + 400 }
      const seconds = gestureSeekSeconds(gesture.side)
      try {
        const v = video() as HTMLVideoElement | null
        if (v) {
          const duration = Number.isFinite(v.duration) ? v.duration : Infinity
          const burst = seekBurst
          if (burst && burst.side === gesture.side && now - burst.at < 1_500) {
            burst.count += 1
            burst.target = clamp(burst.target + seconds, 0, duration)
            burst.at = now
          } else {
            seekBurst = {
              side: gesture.side,
              at: now,
              target: clamp(v.currentTime + seconds, 0, duration),
              count: 1,
            }
          }
          v.currentTime = seekBurst!.target
        }
      } catch {}
      lastTap = null
    } else {
      lastTap = { x: t.clientX, y: t.clientY, side: gesture.side, time: now }
    }
  }
  gesture = null
}

function onTouchEnd(e: TouchEvent) {
  endGesture(e, false)
}

function onTouchCancel(e: TouchEvent) {
  endGesture(e, true)
}

function onClick(e: MouseEvent) {
  if (!blockClick || !fs()) return
  if (Date.now() > blockClick.time) {
    blockClick = null
    return
  }
  if (Math.hypot(e.clientX - blockClick.x, e.clientY - blockClick.y) < 70) {
    e.preventDefault()
    e.stopImmediatePropagation()
    blockClick = null
  }
}

function onFullscreenChange() {
  holdSpeed.cancel()
  heldVideo = null
  gesture = null
  pinch = null
  primary = null
  firstTouch = null
  drag = null
  pointer = null
  lastTap = null
  seekBurst = null
  clearTimeout(hideJob)
  hud?.remove()
  hud = null
}

function install() {
  if (installed) return
  installed = true
  window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true })
  window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
  window.addEventListener('pointerup', onPointerEnd, { capture: true, passive: true })
  window.addEventListener('pointercancel', onPointerEnd, { capture: true, passive: true })
  window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
  window.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
  window.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: false })
  window.addEventListener('click', onClick, true)
}

function uninstall() {
  if (!installed) return
  installed = false
  window.removeEventListener('pointerdown', onPointerDown, { capture: true })
  window.removeEventListener('pointermove', onPointerMove, { capture: true })
  window.removeEventListener('pointerup', onPointerEnd, { capture: true })
  window.removeEventListener('pointercancel', onPointerEnd, { capture: true })
  window.removeEventListener('touchstart', onTouchStart, { capture: true })
  window.removeEventListener('touchmove', onTouchMove, { capture: true })
  window.removeEventListener('touchend', onTouchEnd, { capture: true })
  window.removeEventListener('touchcancel', onTouchCancel, { capture: true })
  window.removeEventListener('click', onClick, true)
  clearTimeout(hideJob)
  hud?.remove()
  hud = null
  document.getElementById(HUD_CSS_ID)?.remove()
  gesture = null
  pointer = null
  lastTap = null
  blockClick = null
}

function syncOptions() {
  if (enabled()) install()
  else uninstall()
}

export function installGesturesV9() {
  // Hold-to-2×, the pinch and the speed drag are player gestures, independent
  // of the optional brightness / volume gestures below.
  window.addEventListener('touchstart', onPictureTouchStart, { capture: true, passive: true })
  window.addEventListener('touchmove', onPictureTouchMove, { capture: true, passive: false })
  window.addEventListener('touchend', (e) => onPictureTouchEnd(e, false), { capture: true, passive: false })
  window.addEventListener('touchcancel', (e) => onPictureTouchEnd(e, true), { capture: true, passive: false })
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    window.addEventListener(type, onPointerGesture, { capture: true, passive: true })
  }
  window.addEventListener('click', onHoldClick, true)
  window.addEventListener('contextmenu', onHoldContextMenu, true)
  window.addEventListener('ratechange', keepPinchSpeed, true)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  syncOptions()
  window.addEventListener(SETTINGS_EVENT, syncOptions)
  window.addEventListener('load', syncOptions)
}
