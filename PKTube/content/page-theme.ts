import { emit } from './utils'

type PageTheme = 'light' | 'dark'

const isDarkColor = (value: string | null | undefined) => {
  if (!value) return false
  const parts = value.match(/[\d.]+/g)
  if (!parts || parts.length < 3) return false
  const [r, g, b] = parts.slice(0, 3).map(Number)
  if (parts.length > 3 && Number(parts[3]) === 0) return false
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128
}

const readTheme = (): PageTheme => {
  const root = document.documentElement
  if (root.hasAttribute('dark') || root.getAttribute('data-theme') === 'dark') {
    return 'dark'
  }
  if (document.body) {
    const bodyBackground = getComputedStyle(document.body).backgroundColor
    if (bodyBackground && bodyBackground !== 'rgba(0, 0, 0, 0)' && bodyBackground !== 'transparent') {
      return isDarkColor(bodyBackground) ? 'dark' : 'light'
    }
  }
  const rootBackground = getComputedStyle(root).backgroundColor
  if (rootBackground && rootBackground !== 'rgba(0, 0, 0, 0)' && rootBackground !== 'transparent') {
    return isDarkColor(rootBackground) ? 'dark' : 'light'
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Reports the theme of the YouTube page itself, not the app's theme. The
 * toolbar switch follows it so the pill blends with whichever page is
 * underneath (YouTube light, YouTube Music dark, or the reverse).
 */
export function installPageTheme() {
  let last: PageTheme | '' = ''

  const send = () => {
    const theme = readTheme()
    if (theme === last) return
    last = theme
    emit('page-theme', { theme })
  }

  let pending: ReturnType<typeof setTimeout> | undefined
  const later = () => {
    clearTimeout(pending)
    pending = setTimeout(() => {
      send()
      setTimeout(send, 500)
    }, 100)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', later, { once: true })
  } else {
    later()
  }
  window.addEventListener('load', later)
  window.addEventListener('yt-navigate-finish', later)
  window.addEventListener('yt-page-data-updated', later)
  document.addEventListener('yt-navigate-finish', later)
  window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', later)

  const observer = new MutationObserver(later)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['dark', 'data-theme', 'style'],
  })
}
