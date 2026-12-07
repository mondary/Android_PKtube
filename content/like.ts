import { emit } from './utils'

// YouTube renamed the like renderer over time; the selectors it has used are
// listed newest first. aria-pressed is the state the site itself keeps.
const BUTTON_SELECTORS = [
  'like-button-view-model button',
  'ytm-like-button-renderer button',
  'segmented-like-dislike-button-view-model button',
  '#like-button button',
]

function likeButton(): HTMLElement | null {
  for (const selector of BUTTON_SELECTORS) {
    const button = document.querySelector<HTMLElement>(selector)
    if (button) return button
  }
  return null
}

function isLiked(button: HTMLElement): boolean {
  if (button.getAttribute('aria-pressed') === 'true') return true
  const label = (button.getAttribute('aria-label') || '').toLowerCase()
  return label.includes('unlike') || label.includes("n'aime") || label.includes('n’aime')
}

type LikeState = { liked: boolean; available: boolean }
let last: LikeState | null = null

/**
 * What the car's like button should draw. Only changes are sent: the page
 * mutates constantly and the session rebuild costs a notification update.
 */
export function reportLikeState() {
  const button = likeButton()
  const next: LikeState = { liked: button ? isLiked(button) : false, available: Boolean(button) }
  if (last && last.liked === next.liked && last.available === next.available) return
  last = next
  emit('like-state', next)
}

/**
 * The car has no like button of its own: this clicks the page's, then reports
 * where YouTube landed. The optimistic report fills the car's button at once,
 * and the delayed ones correct it once the site has applied the change.
 */
export function toggleLike() {
  const button = likeButton()
  if (!button) {
    last = { liked: false, available: false }
    emit('like-state', last)
    return
  }
  const target: LikeState = { liked: !isLiked(button), available: true }
  button.click()
  last = target
  emit('like-state', target)
  setTimeout(reportLikeState, 600)
  setTimeout(reportLikeState, 1_600)
}

let installed = false

export function installLike() {
  if (installed) return
  installed = true
  let pending: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    clearTimeout(pending)
    pending = setTimeout(reportLikeState, 400)
  }
  new MutationObserver(schedule).observe(document.documentElement || document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-label'],
  })
  document.addEventListener('yt-navigate-finish', () => {
    last = null
    setTimeout(reportLikeState, 800)
  })
  reportLikeState()
}
