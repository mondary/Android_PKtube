import { cadrageEnabled, getCadrageLevel, setCadrageLevel } from './cadrage-v2'
import { PIP_ICON_SVG } from './pip-icon'
import { emit, nouPolicy } from './utils'

const ID = 'pk-toolbar-v9'
const SETTINGS_EVENT = 'noutube:settings'
const RATES = [1, 1.25, 1.5, 1.75, 2]
const QUALITIES = [
  ['auto', 'Auto'],
  ['small', '240'],
  ['medium', '360'],
  ['hd720', '720'],
  ['hd1080', '1080'],
] as const

let installed = false
let selectedQuality: string | null = null
let refreshJob: any = 0
let observer: MutationObserver | null = null
let bar: HTMLElement | null = null

const enabled = () => (window.NouTube?.getSettings?.() as any)?.fullscreenToolbarV9 === true
const fs = () => document.fullscreenElement || (document as any).webkitFullscreenElement
const player = () => document.getElementById('movie_player') as any
const video = () => (player()?.querySelector('video') || document.querySelector('video')) as HTMLVideoElement | null

function qualityOptions() {
  try {
    const values = player()?.getAvailableQualityLevels?.()
    return Array.isArray(values) && values.length ? new Set(values) : null
  } catch {
    return null
  }
}

function savedQuality() {
  try {
    const s = JSON.parse(localStorage.getItem('nou:settings') || '{}')
    return s.playbackQuality || 'auto'
  } catch {
    return 'auto'
  }
}

function refresh() {
  const el = document.getElementById(ID)
  if (!el) return
  const rate = video()?.playbackRate || window.NouTube?.getPlaybackRate?.() || 1
  const allowed = qualityOptions()
  const current = selectedQuality ?? savedQuality()
  el.querySelectorAll('[data-rate]').forEach((b: any) => {
    const active = Math.abs(rate - Number(b.dataset.rate)) < 0.025
    b.classList.toggle('active', active)
    b.setAttribute('aria-pressed', String(active))
  })
  el.querySelectorAll('[data-quality]').forEach((b: any) => {
    const q = b.dataset.quality
    const ok = q === 'auto' || !allowed || allowed.has(q)
    b.disabled = !ok
    b.classList.toggle('active', current === q)
    b.setAttribute('aria-pressed', String(current === q))
  })
}

function setRate(value: number) {
  try {
    if (window.NouTube?.setPlaybackRate) window.NouTube.setPlaybackRate(value)
    else player()?.setPlaybackRate?.(value)
    const v = video()
    if (v) v.playbackRate = value
  } catch (e) {
    console.warn('[PKTube rate]', e)
  }
  refresh()
}

function setQuality(q: string) {
  const p = player()
  if (!p) return
  const allowed = qualityOptions()
  if (q !== 'auto' && allowed && !allowed.has(q)) return
  try {
    if (window.NouTube?.setPlaybackQuality) window.NouTube.setPlaybackQuality(q)
    else if (p.setPlaybackQualityRange) p.setPlaybackQualityRange(q, q)
    else if (p.setPlaybackQuality) p.setPlaybackQuality(q)
    else return
    selectedQuality = q
    refresh()
  } catch (e) {
    console.warn('[PKTube quality]', e)
  }
}

function create() {
  const root = fs()
  if (!root || root.querySelector('#' + ID)) return
  const el = document.createElement('div')
  el.id = ID
  el.setAttribute('data-nou-toolbar', '')
  const speeds = document.createElement('div')
  speeds.className = 'group'
  for (const n of RATES) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.rate = String(n)
    b.textContent = String(n).replace('.', ',') + '×'
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      setRate(n)
    })
    speeds.appendChild(b)
  }
  const sep = document.createElement('span')
  sep.className = 'sep'
  const qualities = document.createElement('div')
  qualities.className = 'group'
  for (const [value, label] of QUALITIES) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.quality = value
    b.textContent = label
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      setQuality(value)
    })
    qualities.appendChild(b)
  }
  el.append(speeds, sep, qualities)
  if (window.isAndroid || (window as any).NouTubeIOS) {
    const pipSep = document.createElement('span')
    pipSep.className = 'sep'
    const pip = document.createElement('button')
    pip.type = 'button'
    pip.className = 'icon'
    pip.innerHTML = nouPolicy.createHTML(PIP_ICON_SVG)
    pip.title = 'Picture-in-Picture'
    pip.setAttribute('aria-label', 'Picture-in-Picture')
    pip.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      emit('pip')
    })
    el.append(pipSep, pip)
  }
  if (cadrageEnabled()) {
    const sep2 = document.createElement('span')
    sep2.className = 'sep'
    const framing = document.createElement('div')
    framing.className = 'group cadrage'
    const range = document.createElement('input')
    range.type = 'range'
    range.min = '0'
    range.max = '100'
    range.step = '5'
    range.value = String(getCadrageLevel())
    range.title = 'Cadrage : image entière ↔ écran rempli'
    range.setAttribute('aria-label', 'Cadrage vidéo')
    const value = document.createElement('span')
    value.className = 'cadrage-value'
    value.textContent = getCadrageLevel() + '%'
    range.addEventListener('input', () => {
      const next = Number(range.value)
      setCadrageLevel(next)
      value.textContent = Math.round(next) + '%'
    })
    framing.append(range, value)
    el.append(sep2, framing)
  }
  for (const type of [
    'pointerdown',
    'pointermove',
    'pointerup',
    'touchstart',
    'touchmove',
    'touchend',
    'mousedown',
    'mouseup',
    'dblclick',
    'contextmenu',
  ]) {
    el.addEventListener(type, (e) => e.stopPropagation())
  }
  root.appendChild(el)
  bar = el
  refresh()
}

const styleText = `
  #${ID}{display:none!important;position:absolute!important;left:50%!important;
    top:9%!important;transform:translateX(-50%)!important;
    max-width:calc(100% - 70px)!important;box-sizing:border-box!important;
    gap:4px!important;align-items:center!important;padding:4px!important;
    border:1px solid rgba(255,255,255,.15)!important;border-radius:50px!important;
    background:rgba(15,15,17,.75)!important;color:white!important;
    backdrop-filter:blur(9px)!important;-webkit-backdrop-filter:blur(9px)!important;
    overflow-x:auto!important;scrollbar-width:none!important;
    z-index:2147483645!important;pointer-events:auto!important}
  #${ID}::-webkit-scrollbar{display:none!important}
  #${ID} .group{display:flex!important;flex:0 0 auto!important;gap:2px!important;align-items:center!important}
  #${ID} .sep{height:22px!important;flex:0 0 1px!important;background:#777!important;margin:0 2px!important}
  #${ID} button{appearance:none!important;border:0!important;border-radius:30px!important;
    background:transparent!important;color:#ddd!important;min-width:36px!important;
    height:34px!important;padding:0 8px!important;
    font:600 12px Arial,sans-serif!important;white-space:nowrap!important;
    touch-action:manipulation!important;-webkit-tap-highlight-color:transparent!important}
  #${ID} button.active{background:#f5f5f5!important;color:#161616!important}
  #${ID} button:disabled{opacity:.3!important}
  #${ID} button.icon{display:flex!important;align-items:center!important;justify-content:center!important;padding:0 10px!important}
  #${ID} button.icon svg{width:18px!important;height:18px!important;display:block!important}
  #${ID} .cadrage{gap:6px!important}
  #${ID} .cadrage input{width:110px!important;height:24px!important;margin:0!important;
    padding:0!important;accent-color:white!important;touch-action:pan-x!important}
  #${ID} .cadrage-value{font:600 11px Arial,sans-serif!important;color:#ddd!important;
    min-width:34px!important;text-align:right!important;font-variant-numeric:tabular-nums!important}
  :fullscreen:has(#player-control-overlay.fadein) > #${ID},
  :-webkit-full-screen:has(#player-control-overlay.fadein) > #${ID},
  :fullscreen:has(.player-controls-content.fadein) > #${ID}{display:flex!important}
`

function sync() {
  if (!installed) return
  observer?.disconnect()
  clearInterval(refreshJob)
  refreshJob = 0
  const root = fs()
  if (root) {
    create()
    refresh()
    refreshJob = setInterval(refresh, 1400)
    observer?.observe(root, { childList: true, subtree: true })
  } else {
    bar?.remove()
    bar = null
  }
}

function onFullscreen() {
  sync()
}
function onRate() {
  refresh()
}

function install() {
  if (installed) return
  installed = true
  const style = document.createElement('style')
  style.id = ID + '-css'
  style.textContent = styleText
  ;(document.head || document.documentElement).appendChild(style)
  observer = new MutationObserver(() => {
    if (fs()) create()
  })
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('webkitfullscreenchange', onFullscreen)
  document.addEventListener('ratechange', onRate, true)
  sync()
}

function uninstall() {
  if (!installed) return
  installed = false
  observer?.disconnect()
  observer = null
  clearInterval(refreshJob)
  refreshJob = 0
  document.removeEventListener('fullscreenchange', onFullscreen)
  document.removeEventListener('webkitfullscreenchange', onFullscreen)
  document.removeEventListener('ratechange', onRate, true)
  bar?.remove()
  bar = null
  document.getElementById(ID + '-css')?.remove()
}

function syncOptions() {
  if (enabled()) install()
  else uninstall()
}

export function installFullscreenToolbarV9() {
  syncOptions()
  window.addEventListener(SETTINGS_EVENT, syncOptions)
  window.addEventListener('load', syncOptions)
}
