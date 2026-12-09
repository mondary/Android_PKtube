const ROW = 'ytm-playlist-video-renderer'
const P = 'pk-wl-swipe'
const WIDTH = 96
const SETTINGS_EVENT = 'noutube:settings'

let installed = false
let observer: MutationObserver | null = null
let opened: any = null
let busy = false
let scanTimer: any = null
let messageTimer: any = null

const enabled = () => (window.NouTube?.getSettings?.() as any)?.watchLaterSwipe === true
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const isWL = () =>
  location.pathname === '/playlist' && new URLSearchParams(location.search).get('list') === 'WL'

const norm = (x: any) =>
  String(x || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

function say(message: string) {
  let el = document.getElementById(P + '-message')
  if (!el) {
    el = document.createElement('div')
    el.id = P + '-message'
    document.body.appendChild(el)
  }
  el.textContent = message
  el.classList.add('visible')
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => el?.classList.remove('visible'), 4200)
}

function shift(row: any, px: number) {
  row.style.setProperty('--' + P + '-shift', -clamp(px, 0, WIDTH) + 'px')
}

function close(row: any) {
  if (!row) return
  row.classList.remove(P + '-open', P + '-drag')
  shift(row, 0)
  if (opened === row) opened = null
}

function open(row: any) {
  if (opened && opened !== row) close(opened)
  row.classList.remove(P + '-drag')
  row.classList.add(P + '-open')
  shift(row, WIDTH)
  opened = row
}

function status(row: any) {
  const bar = row.querySelector(
    '.thumbnail-overlay-resume-playback-progress,[class*="resume-playback-progress"]',
  )
  let pct = NaN
  if (bar) {
    const raw = bar.style && bar.style.width
    if (raw && raw.endsWith('%')) pct = parseFloat(raw)
    if (!Number.isFinite(pct) && bar.parentElement) {
      const max = bar.parentElement.getBoundingClientRect().width
      if (max) pct = (100 * bar.getBoundingClientRect().width) / max
    }
  }
  let badge = row.querySelector('.' + P + '-status')
  if (!badge) {
    badge = document.createElement('span')
    badge.className = P + '-status'
    row.appendChild(badge)
  }
  const watched = Number.isFinite(pct) && pct >= 90
  row.classList.toggle(P + '-seen', watched)
  badge.textContent = !Number.isFinite(pct)
    ? 'À voir'
    : watched
      ? '✓ Vue · ' + Math.round(pct) + '%'
      : 'En cours · ' + Math.round(pct) + '%'
}

function visible(el: any) {
  if (!(el instanceof Element) || !el.isConnected) return false
  if (el.closest('[hidden],[aria-hidden="true"],[inert]')) return false
  const box = el.getBoundingClientRect()
  if (!box.width || !box.height) return false
  const s = getComputedStyle(el)
  return s.display !== 'none' && s.visibility !== 'hidden'
}

function getMenuButton(row: any) {
  const nodes = Array.from(
    row.querySelectorAll('button, [role="button"], ytm-menu-button-renderer'),
  ).filter(
    (el: any) => el.isConnected && !el.closest('.' + P + '-remove') && !el.closest('.' + P + '-status'),
  ) as any[]

  const labeled = nodes.find((el) => {
    const name = norm(
      [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-tooltip')]
        .filter(Boolean)
        .join(' '),
    )
    return /\b(menu|options|option|actions|action|more|plus)\b/.test(name)
  })
  if (labeled) return labeled

  const nested = nodes.find((el) =>
    el.closest(
      'ytm-menu-renderer,ytm-menu,ytm-menu-button-renderer,.compact-media-item-menu,.menu-button',
    ),
  )
  if (nested) return nested

  const popup = nodes.find((el) => el.hasAttribute('aria-haspopup'))
  if (popup) return popup

  return nodes.find((el) => el.matches('button')) || null
}

function isRemoveLabel(value: any) {
  const t = norm(value)
  return (
    t.length > 0 &&
    t.length < 180 &&
    /\b(retirer|supprimer|enlever|oter|remove|delete)\b/.test(t) &&
    /watch\s*later|regarder\s*plus\s*tard|a\s*voir\s*plus\s*tard/.test(t)
  )
}

function findRemoveOption() {
  const scope = [
    '#content-wrapper',
    'ytm-bottom-sheet-renderer',
    '.yt-spec-bottom-sheet-layout',
    'ytm-menu-popup-renderer',
    'tp-yt-paper-listbox',
    'ytm-menu-renderer',
  ].join(',')

  const selector = [
    'ytm-toggle-menu-service-item-renderer',
    'ytm-menu-service-item-renderer',
    'ytm-menu-item-renderer',
    'yt-list-item-view-model',
    'tp-yt-paper-item',
    '[role="menuitem"]',
    'button',
    '[role="button"]',
  ].join(',')

  const scopes = Array.from(document.querySelectorAll(scope)).filter(visible)
  for (const panel of scopes) {
    const candidates = panel.querySelectorAll(selector)
    for (const el of Array.from(candidates) as any[]) {
      if (!visible(el) || el.closest(ROW)) continue
      const text = [el.getAttribute('aria-label'), el.innerText, el.textContent]
        .filter(Boolean)
        .join(' ')
      if (!isRemoveLabel(text)) continue
      if (el.matches("button,[role='menuitem'],[role='button']")) return el
      return el.querySelector("button,[role='button'],[role='menuitem']") || el
    }
  }
  return null
}

function menuDiagnostic() {
  const root = document.querySelector(
    '#content-wrapper,ytm-bottom-sheet-renderer,.yt-spec-bottom-sheet-layout',
  )
  return root && (root as any).innerText
    ? (root as any).innerText.trim().replace(/\s+/g, ' ').slice(0, 160)
    : 'aucun menu détecté'
}

async function removeOne(row: any) {
  if (!enabled() || !isWL() || busy || !row.isConnected) return
  busy = true
  const red = row.querySelector('.' + P + '-remove')
  if (red) red.disabled = true

  try {
    row._nouBlockUntil = 0
    const menu = getMenuButton(row)
    close(row)

    if (!menu) {
      const count = row.querySelectorAll('button').length
      say('Trois points introuvables (' + count + ' bouton(s) HTML).')
      return
    }

    menu.click()

    let action = null
    for (let i = 0; i < 24; i++) {
      action = findRemoveOption()
      if (action) break
      await wait(120)
    }

    if (!action) {
      say('Menu non reconnu : ' + menuDiagnostic())
      return
    }

    action.click()

    let removed = false
    for (let i = 0; i < 25; i++) {
      if (!row.isConnected) {
        removed = true
        break
      }
      await wait(120)
    }

    say(
      removed
        ? '✓ Vidéo disparue de Watch Later.'
        : 'Retrait non confirmé. Vérifie le menu YouTube.',
    )
  } catch (e) {
    console.warn('[PKTube Watch Later swipe]', e)
    say("Erreur d'action YouTube : retrait manuel nécessaire.")
  } finally {
    if (red && red.isConnected) red.disabled = false
    busy = false
  }
}

function prepare(row: any) {
  if (row.classList.contains(P)) {
    status(row)
    return
  }
  row.classList.add(P)

  const red = document.createElement('button')
  red.type = 'button'
  red.className = P + '-remove'
  red.textContent = '✕ Retirer'
  red.setAttribute('aria-label', 'Retirer cette vidéo de Watch Later')
  red.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void removeOne(row)
  })
  row.appendChild(red)

  let gesture: any = null

  row.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      gesture = null
      if (!enabled() || !isWL() || event.touches.length !== 1) return
      const target = event.target as Element
      if (target.closest?.('button,[role="button"],input,select,.drag-handle')) return
      const t = event.touches[0]
      const start = row.classList.contains(P + '-open') ? WIDTH : 0
      gesture = { id: t.identifier, x: t.clientX, y: t.clientY, start, amount: start, active: false }
    },
    { passive: true },
  )

  row.addEventListener(
    'touchmove',
    (event: TouchEvent) => {
      if (!gesture || !enabled() || event.touches.length !== 1) return
      const t = Array.from(event.touches).find((item) => item.identifier === gesture.id)
      if (!t) return

      const dx = t.clientX - gesture.x
      const dy = t.clientY - gesture.y
      if (!gesture.active) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          gesture = null
          return
        }
        if (Math.abs(dx) < 13 || Math.abs(dx) < 1.3 * Math.abs(dy)) return
        if ((gesture.start === 0 && dx > 0) || (gesture.start === WIDTH && dx < 0)) {
          gesture = null
          return
        }
        gesture.active = true
        row.classList.add(P + '-drag')
        if (opened && opened !== row) close(opened)
      }

      if (event.cancelable) event.preventDefault()
      event.stopPropagation()
      gesture.amount = clamp(gesture.start - dx, 0, WIDTH)
      shift(row, gesture.amount)
    },
    { passive: false },
  )

  const finish = (event: TouchEvent) => {
    if (!gesture) return
    if (gesture.active) {
      if (event.cancelable) event.preventDefault()
      event.stopPropagation()
      if (gesture.amount >= WIDTH / 2) open(row)
      else close(row)
      row._nouBlockUntil = Date.now() + 350
    }
    gesture = null
  }

  row.addEventListener('touchend', finish, { passive: false })
  row.addEventListener('touchcancel', finish, { passive: false })

  row.addEventListener(
    'click',
    (event: Event) => {
      if (!enabled()) return
      const target = event.target as Element
      if (target.closest?.('.' + P + '-remove')) return
      if (Date.now() < (row._nouBlockUntil || 0)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        row._nouBlockUntil = 0
      }
    },
    true,
  )

  status(row)
}

const styleText = [
  ROW + '.' + P + '{position:relative!important;overflow:hidden!important;--' + P + '-shift:0px}',
  ROW + '.' + P + ' > :not(.' + P + '-remove){transform:translateX(var(--' + P + '-shift))!important;transition:transform .18s ease!important}',
  ROW + '.' + P + '-drag > :not(.' + P + '-remove){transition:none!important}',
  '.' + P + '-remove{position:absolute!important;top:0!important;right:0!important;bottom:0!important;width:' + WIDTH + 'px!important;display:flex!important;align-items:center!important;justify-content:center!important;z-index:3!important;border:0!important;background:#b53838!important;color:#fff!important;font:600 13px Arial,sans-serif!important;transform:translateX(calc(100% + var(--' + P + '-shift)))!important;transition:transform .18s ease!important;touch-action:manipulation!important}',
  '.' + P + '-drag .' + P + '-remove{transition:none!important}',
  '.' + P + '-status{position:absolute!important;top:6px!important;left:7px!important;z-index:4!important;padding:5px 7px!important;border-radius:7px!important;background:rgba(25,25,28,.9)!important;color:white!important;font:700 10px Arial,sans-serif!important;pointer-events:none!important}',
  '.' + P + '-seen .' + P + '-status{background:#eee!important;color:#151515!important}',
  '.' + P + '-seen ytm-thumbnail-renderer{filter:grayscale(.7) brightness(.87)!important}',
  '#' + P + '-message{position:fixed!important;left:50%!important;bottom:85px!important;transform:translateX(-50%)!important;max-width:88vw!important;box-sizing:border-box!important;padding:12px 16px!important;border-radius:14px!important;background:rgba(25,25,28,.96)!important;color:white!important;font:500 13px Arial,sans-serif!important;text-align:center!important;z-index:2147483647!important;opacity:0!important;pointer-events:none!important;transition:opacity .15s!important}',
  '#' + P + '-message.visible{opacity:1!important}',
].join('\n')

function scan() {
  if (!installed || !enabled() || !isWL()) return
  document.querySelectorAll(ROW).forEach(prepare)
}

function onScan() {
  scan()
}

function onDocumentClick(event: Event) {
  if (opened && !opened.contains(event.target)) close(opened)
}

function install() {
  if (installed) return
  installed = true

  const style = document.createElement('style')
  style.id = P + '-style'
  style.textContent = styleText
  ;(document.head || document.documentElement).appendChild(style)

  observer = new MutationObserver((records) => {
    if (!installed || !enabled() || !isWL() || scanTimer !== null) return
    const added = records.some((record) =>
      Array.from(record.addedNodes).some(
        (node) =>
          node instanceof Element && (node.matches(ROW) || Boolean(node.querySelector(ROW))),
      ),
    )
    if (added) {
      scanTimer = setTimeout(() => {
        scanTimer = null
        scan()
      }, 130)
    }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })

  document.addEventListener('yt-page-data-updated', onScan)
  window.addEventListener('popstate', onScan)
  document.addEventListener('click', onDocumentClick)

  scan()
}

function uninstall() {
  if (!installed) return
  installed = false
  observer?.disconnect()
  observer = null
  clearTimeout(scanTimer)
  scanTimer = null
  close(opened)
  opened = null
  document.getElementById(P + '-style')?.remove()
  document.getElementById(P + '-message')?.remove()
  document.removeEventListener('yt-page-data-updated', onScan)
  window.removeEventListener('popstate', onScan)
  document.removeEventListener('click', onDocumentClick)
  document.querySelectorAll('.' + P).forEach((row: any) => {
    row.classList.remove(P, P + '-open', P + '-drag', P + '-seen')
    row.querySelectorAll('.' + P + '-remove, .' + P + '-status').forEach((el: any) => el.remove())
  })
}

function sync() {
  if (enabled() && isWL()) install()
  else uninstall()
}

/**
 * Watch Later swipe-to-remove. Opt-in (Settings → Préférences YouTube), because
 * it drives YouTube's own menu to remove a video. Runs only on the WL playlist.
 */
export function installWatchLaterSwipe() {
  sync()
  window.addEventListener(SETTINGS_EVENT, sync)
  window.addEventListener('load', sync)
  document.addEventListener('yt-navigate-finish', sync)
}
