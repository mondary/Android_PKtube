const ID = 'pk-cadrage-v2'
const STORE = 'nou-cadrage-preference'
const SETTINGS_EVENT = 'noutube:settings'
// Told whenever the level moves: the toolbar's slider follows a pinch.
export const CADRAGE_EVENT = 'noutube:cadrage'

let installed = false
let level = 100
let currentVideo: HTMLVideoElement | null = null
let currentRoot: Element | null = null
let appliedScale = 1
let previousStyles: Array<{ el: HTMLElement; property: string; value: string; priority: string }> = []
let bar: HTMLElement | null = null
let range: HTMLInputElement | null = null
let amount: HTMLElement | null = null
let fitButton: HTMLButtonElement | null = null
let fillButton: HTMLButtonElement | null = null
let timer: any = null

const enabled = () => (window.NouTube?.getSettings?.() as any)?.cadrageV2 === true
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const fullscreen = () => document.fullscreenElement || (document as any).webkitFullscreenElement

try {
  const saved = localStorage.getItem(STORE)
  if (saved !== null && Number.isFinite(Number(saved))) {
    level = clamp(Math.round(Number(saved) / 5) * 5, 0, 100)
  }
} catch {}

function remember(el: HTMLElement, property: string) {
  previousStyles.push({
    el,
    property,
    value: el.style.getPropertyValue(property),
    priority: el.style.getPropertyPriority(property),
  })
}

function restore() {
  for (const entry of previousStyles.reverse()) {
    if (entry.value) entry.el.style.setProperty(entry.property, entry.value, entry.priority)
    else entry.el.style.removeProperty(entry.property)
  }
  previousStyles = []
  currentVideo = null
  currentRoot = null
  appliedScale = 1
}

function videoIn(root: Element) {
  const v = root.querySelector('#movie_player video') || root.querySelector('video')
  return v instanceof HTMLVideoElement ? v : null
}

function prepare(v: HTMLVideoElement, root: Element) {
  if (v === currentVideo && root === currentRoot) return
  restore()
  currentVideo = v
  currentRoot = root
  for (const property of ['scale', 'object-fit', 'transform-origin']) remember(v, property)
  v.style.setProperty('object-fit', 'contain', 'important')
  v.style.setProperty('transform-origin', 'center center', 'important')
  v.style.setProperty('scale', '1', 'important')
  for (let p = v.parentElement; p && p !== root; p = p.parentElement) {
    remember(p as HTMLElement, 'overflow')
    ;(p as HTMLElement).style.setProperty('overflow', 'visible', 'important')
  }
  appliedScale = 1
}

function apply() {
  const root = fullscreen()
  if (!root) return
  const v = videoIn(root)
  if (!v) return
  prepare(v, root)
  if (!v.videoWidth || !v.videoHeight) return

  const screen = root.getBoundingClientRect()
  const box = v.getBoundingClientRect()
  if (!screen.width || !screen.height || !box.width || !box.height) return

  const boxW = box.width / appliedScale
  const boxH = box.height / appliedScale
  const contained = Math.min(boxW / v.videoWidth, boxH / v.videoHeight)
  const imageW = v.videoWidth * contained
  const imageH = v.videoHeight * contained
  if (!imageW || !imageH) return

  const fit = Math.min(screen.width / imageW, screen.height / imageH)
  const cover = Math.max(screen.width / imageW, screen.height / imageH)
  appliedScale = fit + ((cover - fit) * level) / 100
  v.style.setProperty('scale', String(appliedScale), 'important')
}

function syncButtons() {
  if (range) range.value = String(level)
  if (amount) amount.textContent = level + '%'
  if (fitButton) fitButton.classList.toggle('on', level === 0)
  if (fillButton) fillButton.classList.toggle('on', level === 100)
}

export const cadrageEnabled = enabled
export const getCadrageLevel = () => level
export function setCadrageLevel(value: number) {
  choose(value)
}

function choose(value: number) {
  level = clamp(Math.round(value / 5) * 5, 0, 100)
  try {
    localStorage.setItem(STORE, String(level))
  } catch {}
  syncButtons()
  apply()
  window.dispatchEvent(new window.Event(CADRAGE_EVENT))
}

function makeButton(label: string, fn: () => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = label
  el.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    fn()
  })
  return el
}

function mount(root: Element) {
  if (bar?.parentElement === root) return
  bar?.remove()
  bar = document.createElement('div')
  bar.id = ID
  bar.setAttribute('data-nou-toolbar', '')
  bar.setAttribute('aria-label', 'Cadrage vidéo')

  fitButton = makeButton('Cadrer', () => choose(0))
  fitButton.title = 'Afficher toute la vidéo sans recadrage'
  range = document.createElement('input')
  range.type = 'range'
  range.min = '0'
  range.max = '100'
  range.step = '5'
  range.setAttribute('aria-label', 'Cadrage : de image entière à écran rempli')
  range.addEventListener('input', (e) => {
    e.stopPropagation()
    choose(Number(range!.value))
  })
  amount = document.createElement('span')
  amount.className = 'amount'
  fillButton = makeButton('Remplir', () => choose(100))
  fillButton.title = 'Occuper tout l’écran sans déformer l’image'
  bar.append(fitButton, range, amount, fillButton)

  for (const type of [
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'mousedown',
    'mouseup',
    'dblclick',
    'contextmenu',
  ]) {
    bar.addEventListener(type, (e) => e.stopPropagation())
  }
  root.appendChild(bar)
  syncButtons()
}

function sync() {
  if (!installed) return
  const root = fullscreen()
  if (!root) {
    restore()
    bar?.remove()
    bar = null
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    return
  }
  // One bar at the top when the fullscreen toolbar is on: it carries the
  // framing slider itself, so this standalone bar must stay out of the way.
  if ((window.NouTube?.getSettings?.() as any)?.fullscreenToolbarV9 === true) {
    bar?.remove()
    bar = null
  } else {
    mount(root)
  }
  apply()
  if (timer === null) timer = setInterval(sync, 1000)
}

const styleText = `
  #${ID}{display:none!important;position:absolute!important;left:50%!important;
    bottom:15%!important;transform:translateX(-50%)!important;
    z-index:2147483645!important;align-items:center!important;gap:10px!important;
    width:min(480px,calc(100% - 110px))!important;box-sizing:border-box!important;
    padding:6px 9px!important;border-radius:50px!important;
    background:rgba(17,17,20,.73)!important;color:white!important;
    backdrop-filter:blur(10px)!important;-webkit-backdrop-filter:blur(10px)!important;
    border:1px solid rgba(255,255,255,.13)!important;
    font:600 12px Arial,sans-serif!important;pointer-events:auto!important}
  /* A folded phone in landscape has little vertical space. Keep the framing
     bar above the player's lower controls and away from the seek bar. */
  @media (orientation: landscape) and (max-height: 500px) {
    #${ID} { bottom: 27%!important; }
  }
  :fullscreen:has(#player-control-overlay.fadein) > #${ID},
  :-webkit-full-screen:has(#player-control-overlay.fadein) > #${ID},
  :fullscreen:has(.player-controls-content.fadein) > #${ID},
  :-webkit-full-screen:has(.player-controls-content.fadein) > #${ID},
  :fullscreen:not(:has(#player-control-overlay)) > #${ID}
    {display:flex!important}
  #${ID} button{border:0!important;border-radius:30px!important;
    flex:0 0 auto!important;padding:9px 11px!important;min-height:34px!important;
    color:#e6e6e9!important;background:transparent!important;
    font:600 12px Arial,sans-serif!important;touch-action:manipulation!important;
    -webkit-tap-highlight-color:transparent!important}
  #${ID} button.on{background:#f5f5f5!important;color:#18181b!important}
  #${ID} .amount{width:30px!important;flex:0 0 auto!important;
    text-align:right!important;font-variant-numeric:tabular-nums!important;
    font-size:11px!important;color:rgba(255,255,255,.85)!important}
  #${ID} input[type=range]{appearance:none!important;-webkit-appearance:none!important;
    flex:1 1 auto!important;min-width:20px!important;width:100%!important;
    height:24px!important;padding:0!important;margin:0!important;
    background:transparent!important;touch-action:pan-x!important;
    accent-color:white!important}
  #${ID} input::-webkit-slider-runnable-track{height:3px!important;
    border-radius:10px!important;background:rgba(255,255,255,.36)!important}
  #${ID} input::-webkit-slider-thumb{-webkit-appearance:none!important;
    width:13px!important;height:13px!important;margin-top:-5px!important;
    border:0!important;border-radius:50%!important;background:#fff!important}
`

function onFullscreen() {
  sync()
}
function onMetadata() {
  sync()
}
function onResize() {
  sync()
}

function install() {
  if (installed) return
  installed = true
  const style = document.createElement('style')
  style.id = ID + '-css'
  style.textContent = styleText
  ;(document.head || document.documentElement).appendChild(style)
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('webkitfullscreenchange', onFullscreen)
  document.addEventListener('loadedmetadata', onMetadata, true)
  window.addEventListener('resize', onResize)
  sync()
}

function uninstall() {
  if (!installed) return
  installed = false
  document.removeEventListener('fullscreenchange', onFullscreen)
  document.removeEventListener('webkitfullscreenchange', onFullscreen)
  document.removeEventListener('loadedmetadata', onMetadata, true)
  window.removeEventListener('resize', onResize)
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
  restore()
  bar?.remove()
  bar = null
  range = null
  amount = null
  fitButton = null
  fillButton = null
  document.getElementById(ID + '-css')?.remove()
}

function syncOptions() {
  if (enabled()) install()
  else uninstall()
}

export function installCadrageV2() {
  syncOptions()
  window.addEventListener(SETTINGS_EVENT, syncOptions)
  window.addEventListener('load', syncOptions)
}
