import { nouPolicy } from './utils'

const ID = 'pk-watch-later-tab'
const STYLE_ID = 'pk-watch-later-tab-style'
const WATCH_LATER_URL = 'https://m.youtube.com/playlist?list=WL'
const SETTINGS_EVENT = 'noutube:settings'

const enabled = () => window.NouTube?.getSettings?.()?.watchLaterTab !== false

const isYouTubeMobile = () => {
  const host = location.host
  return host === 'm.youtube.com' || host === 'www.youtube.com' || host === 'youtube.com'
}

function label() {
  const language = (document.documentElement.lang || navigator.language || '').toLowerCase()
  return language.startsWith('fr') ? 'À voir' : 'Watch later'
}

function remove() {
  document.getElementById(ID)?.remove()
  document.getElementById(STYLE_ID)?.remove()
}

function ensure() {
  if (!enabled() || !isYouTubeMobile()) {
    remove()
    return
  }
  if (document.getElementById(ID)) {
    return
  }
  const bar = document.querySelector('ytm-pivot-bar-renderer')
  if (!bar) {
    return
  }

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      ytm-pivot-bar-renderer {
        display: flex !important;
        align-items: stretch !important;
      }
      ytm-pivot-bar-renderer > ytm-pivot-bar-item-renderer,
      ytm-pivot-bar-renderer > #${ID} {
        flex: 1 1 0 !important;
        min-width: 0 !important;
        width: auto !important;
      }
      #${ID} {
        display: flex !important;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        padding: 4px 0;
        border: none;
        background: transparent;
        color: #ff5252;
        font-size: 10px;
        font-weight: 600;
        cursor: pointer;
      }
      #${ID} svg {
        width: 23px;
        height: 23px;
        display: block;
        fill: currentColor;
      }
    `
    document.head.appendChild(style)
  }

  const button = document.createElement('button')
  button.id = ID
  button.type = 'button'
  button.setAttribute('aria-label', label())
  button.title = label()
  button.innerHTML = nouPolicy.createHTML(`
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm.5-13h-1v6l4.5 2.7.5-.86-4-2.34V7Z" />
    </svg>
    <span>${label()}</span>
  `)
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    window.location.assign(WATCH_LATER_URL)
  })
  bar.appendChild(button)
}

/**
 * Adds the Watch Later shortcut to YouTube's own bottom bar. On by default,
 * switchable from Settings → Préférences YouTube. The bar is rebuilt by
 * YouTube on navigation, so a coalesced observer puts the button back.
 */
export function installWatchLaterTab() {
  let scheduled = false
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      ensure()
    })
  }

  ensure()
  window.addEventListener('load', schedule)
  window.addEventListener('yt-navigate-finish', schedule)
  window.addEventListener(SETTINGS_EVENT, schedule)
  document.addEventListener('yt-navigate-finish', schedule)

  const observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, { childList: true, subtree: true })
}
