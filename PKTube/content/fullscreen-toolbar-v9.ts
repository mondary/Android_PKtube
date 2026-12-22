import { CADRAGE_EVENT, cadrageEnabled, getCadrageLevel, setCadrageLevel } from './cadrage-v2'
import { readCastAudio } from './cast-audio'
import { readCastCaptions } from './cast-captions'
import { changeVolume, getVolumeControl } from './fullscreen-controls'
import { PIP_ICON_SVG } from './pip-icon'
import { playbackRates } from '../lib/playback-rate'
import { emit, nouPolicy } from './utils'

const ID = 'pk-toolbar-v9'
const SETTINGS_EVENT = 'noutube:settings'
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
let languagePanel: HTMLElement | null = null
let framingRange: HTMLInputElement | null = null
let framingValue: HTMLElement | null = null

// The slider shows the level a pinch just set.
function syncFraming() {
  if (!framingRange || !framingValue) return
  framingRange.value = String(getCadrageLevel())
  framingValue.textContent = getCadrageLevel() + '%'
}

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

function closeLanguages() {
  languagePanel?.remove()
  languagePanel = null
}

function openLanguages(subtitles: boolean, french: boolean) {
  closeLanguages()
  const root = fs()
  const p = player()
  if (!root || !p) return
  const menu = subtitles ? readCastCaptions(p) : readCastAudio(p)
  const panel = document.createElement('div')
  panel.id = `${ID}-languages`
  panel.setAttribute('data-nou-toolbar', '')
  const card = document.createElement('div')
  panel.append(card)
  panel.addEventListener('click', e => {
    e.stopPropagation()
    if (e.target === panel) closeLanguages()
  })
  const title = document.createElement('button')
  title.type = 'button'
  title.textContent = (subtitles ? (french ? 'Sous-titres' : 'Subtitles') : (french ? 'Langue audio' : 'Audio language')) + '   ×'
  title.onclick = closeLanguages
  card.append(title)
  const volume = !subtitles && getVolumeControl()
  if (volume) {
    const row = document.createElement('label')
    const range = document.createElement('input')
    range.type = 'range'
    range.min = '0'
    range.max = String(volume.max)
    range.step = '1'
    range.value = String(volume.value)
    const value = document.createElement('span')
    const update = () => { value.textContent = Math.round(Number(range.value) * 100 / volume.max) + '%' }
    range.oninput = () => {
      changeVolume(Number(range.value), volume.native)
      update()
    }
    update()
    row.append('Volume', range, value)
    card.append(row)
  }
  const note = document.createElement('div')
  const videoId = p.getVideoData?.()?.video_id
  function choice(id: string, name: string) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = name
    button.setAttribute('aria-pressed', String(menu?.currentId === id))
    button.onclick = () => {
      if (p !== player() || p.getVideoData?.()?.video_id !== videoId) return closeLanguages()
      if (subtitles ? readCastCaptions(p, id) : readCastAudio(p, id)) closeLanguages()
      else note.textContent = french ? 'Piste indisponible' : 'Track unavailable'
    }
    card.append(button)
  }
  if (subtitles && menu?.tracks.length) choice('', french ? 'Désactivés' : 'Off')
  for (const track of menu?.tracks ?? []) choice(track.id, track.name)
  if (!menu?.tracks.length) note.textContent = french ? 'Aucune piste disponible' : 'No tracks available'
  card.append(note)
  isolate(panel)
  root.appendChild(panel)
  languagePanel = panel
}

function addLanguageButtons(el: HTMLElement) {
  const french = (document.documentElement.lang || navigator.language).startsWith('fr')
  for (const subtitles of [false, true]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = subtitles ? 'CC' : 'Audio'
    button.setAttribute('aria-label', subtitles ? (french ? 'Sous-titres' : 'Subtitles') : (french ? 'Volume et langue audio' : 'Volume and audio language'))
    button.onclick = e => {
      e.stopPropagation()
      openLanguages(subtitles, french)
    }
    el.append(button)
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
  for (const n of playbackRates) {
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
  el.append(speeds, sep)
  if (window.isAndroid) addLanguageButtons(el)
  el.append(qualities)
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
    framingRange = range
    framingValue = value
    framing.append(range, value)
    el.append(sep2, framing)
  }
  isolate(el)
  root.appendChild(el)
  bar = el
  refresh()
}

function isolate(el: HTMLElement) {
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
}

const styleText = `
  #${ID}-languages{position:absolute!important;inset:0!important;z-index:2147483647!important;
    display:grid!important;place-items:center!important;background:rgba(0,0,0,.4)!important;pointer-events:auto!important}
  #${ID}-languages>div{box-sizing:border-box!important;width:min(330px,90vw)!important;max-height:85vh!important;
    overflow-y:auto!important;overscroll-behavior:contain!important;background:#18181c!important;
    padding:8px!important;border-radius:20px!important;color:white!important;font:500 15px Arial,sans-serif!important}
  #${ID}-languages button,#${ID}-languages label{display:flex!important;align-items:center!important;
    box-sizing:border-box!important;width:100%!important;padding:12px!important;min-height:44px!important;
    border:0!important;border-radius:12px!important;background:transparent!important;color:inherit!important;
    gap:10px!important;font:inherit!important;text-align:left!important}
  #${ID}-languages button:first-child{position:sticky!important;top:0!important;background:#18181c!important;
    font-weight:700!important;justify-content:center!important}
  #${ID}-languages button[aria-pressed=true]{background:#5952d9!important}
  #${ID}-languages input{min-width:0!important;flex:1!important;accent-color:#a7adff!important}
  #${ID}-languages div>div:not(:empty){padding:12px!important;color:#ccc!important}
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
    closeLanguages()
    bar?.remove()
    bar = null
    framingRange = null
    framingValue = null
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
  window.addEventListener(CADRAGE_EVENT, syncFraming)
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
  closeLanguages()
  bar?.remove()
  bar = null
  framingRange = null
  framingValue = null
  window.removeEventListener(CADRAGE_EVENT, syncFraming)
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
