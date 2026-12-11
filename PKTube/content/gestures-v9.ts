import {
  gestureKindAt,
  gestureSeekSeconds,
  gestureSideAt,
  gestureValueDelta,
  sanitizeGestureSensitivity,
  sanitizeGestureZones,
  type GestureSide,
} from '../lib/gesture-zones'
import { createLongPressSpeedController } from '../lib/long-press-speed'

const HUD_ID = 'pk-gesture-hud'
const SETTINGS_EVENT = 'noutube:settings'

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

function makeHud() {
  const root = fs()
  if (!root) return null
  if (hud?.isConnected && root.contains(hud)) return hud
  hud = document.createElement('div')
  hud.id = HUD_ID
  hud.style.cssText = [
    'position:absolute!important',
    'top:50%!important',
    'left:38px!important',
    'transform:translateY(-50%)!important',
    'height:76%!important',
    'width:44px!important',
    'display:flex!important',
    'flex-direction:column!important',
    'align-items:center!important',
    'gap:10px!important',
    'padding:0!important',
    'background:none!important',
    'border:0!important',
    'box-shadow:none!important',
    'z-index:2147483647!important',
    'pointer-events:none!important',
    'visibility:hidden!important',
    'opacity:0!important',
    'font-family:Arial,sans-serif!important',
    'color:white!important',
  ].join(';')
  const icon = document.createElement('div')
  icon.className = 'ng-icon'
  icon.style.cssText = 'font-size:19px;line-height:22px;text-shadow:0 1px 4px #000'
  const percent = document.createElement('div')
  percent.className = 'ng-percent'
  percent.style.cssText = 'font-size:13px;font-weight:600;line-height:16px;text-shadow:0 1px 4px #000'
  const rail = document.createElement('div')
  rail.style.cssText =
    'position:relative;flex:1;width:6px;min-height:0;border-radius:20px;background:rgba(255,255,255,.3);overflow:hidden'
  const fill = document.createElement('div')
  fill.className = 'ng-fill'
  fill.style.cssText =
    'position:absolute;left:0;right:0;bottom:0;width:100%;border-radius:20px;background:rgba(255,255,255,.98)'
  rail.appendChild(fill)
  hud.append(icon, percent, rail)
  root.appendChild(hud)
  return hud
}

function paint(kind: 'brightness' | 'volume', pct: number, side: GestureSide) {
  const el = makeHud()
  if (!el) return
  el.style.setProperty('left', side === 'left' ? '38px' : 'auto', 'important')
  el.style.setProperty('right', side === 'right' ? '38px' : 'auto', 'important')
  ;(el.querySelector('.ng-icon') as HTMLElement).textContent = kind === 'volume' ? '♪' : '☀'
  ;(el.querySelector('.ng-percent') as HTMLElement).textContent = Math.round(clamp(pct, 0, 100)) + '%'
  ;(el.querySelector('.ng-fill') as HTMLElement).style.height = clamp(pct, 0, 100) + '%'
  el.style.setProperty('visibility', 'visible', 'important')
  el.style.setProperty('opacity', '1', 'important')
  clearTimeout(hideJob)
}

function hide() {
  clearTimeout(hideJob)
  hideJob = setTimeout(() => {
    if (!hud) return
    hud.style.setProperty('visibility', 'hidden', 'important')
    hud.style.setProperty('opacity', '0', 'important')
  }, 1000)
}

function zone(x: number, y: number, target: EventTarget | null) {
  const root = fs()
  const a = api()
  if (!root || !a || !token() || !(target instanceof Node) || !root.contains(target)) return null
  if (
    target instanceof Element &&
    target.closest(
      'button,a,input,select,textarea,[role="button"],[data-nou-toolbar],' +
        '#_nou_fs_panel,#_nou_lock_overlay,.player-controls-top,.player-controls-bottom,' +
        '.ytp-chrome-top,.ytp-chrome-bottom',
    )
  ) {
    return null
  }
  if (document.getElementById('_nou_fs_panel') || document.getElementById('_nou_lock_overlay')) return null
  const w = innerWidth
  const h = innerHeight
  if (x < 32 || x > w - 32 || y < h * 0.13 || y > h * 0.87) return null
  const { leftEnd, rightStart, leftAction, rightAction } = zones()
  const side = gestureSideAt(x, w, leftEnd, rightStart)
  if (!side) return null
  const kind = gestureKindAt(side, leftAction, rightAction)
  if (!kind) return null
  if (kind === 'brightness' && typeof a.setBrightness !== 'function') return null
  if (kind === 'volume' && typeof a.setVolumeIndex !== 'function') return null
  return { kind, side }
}

function holdTarget(event: TouchEvent) {
  const path = event.composedPath()
  if (path.some((node) =>
    node instanceof Element &&
    node.matches('button,a,input,select,textarea,[role="button"],.ytp-chrome-top,.ytp-chrome-bottom,.player-controls-top,.player-controls-bottom'),
  )) return null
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
  if (!holdSpeed.active) {
    if (event.touches.length !== 1) {
      holdSpeed.cancel()
      heldVideo = null
      return
    }
    const touch = event.touches[0]
    if (Math.hypot(touch.clientX - holdStart.x, touch.clientY - holdStart.y) > 12) {
      holdSpeed.cancel()
      heldVideo = null
    }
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

function onHoldClick(event: MouseEvent) {
  if (!suppressHoldClickUntil || Date.now() > suppressHoldClickUntil) return
  suppressHoldClickUntil = 0
  event.preventDefault()
  event.stopImmediatePropagation()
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
    // Read once per gesture: changing the setting mid-drag must not make the
    // value jump under the finger.
    sensitivity: sanitizeGestureSensitivity(settings().gestureSensitivity),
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
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      gesture = null
      return
    }
    if (Math.abs(dy) < 7 || Math.abs(dy) < Math.abs(dx) * 1.2) return
    gesture.active = true
    paint(gesture.kind, (gesture.initial / gesture.max) * 100, gesture.side)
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
    paint(gesture.kind, (value / gesture.max) * 100, gesture.side)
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
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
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
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  clearTimeout(hideJob)
  hud?.remove()
  hud = null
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
  // Hold-to-2× is a player gesture, independent of the optional brightness /
  // volume gestures below.
  window.addEventListener('touchstart', onHoldTouchStart, { capture: true, passive: true })
  window.addEventListener('touchmove', onHoldTouchMove, { capture: true, passive: false })
  window.addEventListener('touchend', onHoldTouchEnd, { capture: true, passive: false })
  window.addEventListener('touchcancel', onHoldTouchEnd, { capture: true, passive: false })
  window.addEventListener('click', onHoldClick, true)
  syncOptions()
  window.addEventListener(SETTINGS_EVENT, syncOptions)
  window.addEventListener('load', syncOptions)
}
