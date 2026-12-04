const AUTOPLAY_PARAM = 'pktube_autoplay'

/**
 * Android Auto's voice search opens YouTube's results page in the app. When
 * the request came from the car, follow the first video result automatically
 * so the drive does not have to tap the phone.
 */
export function installAutoSearch() {
  let enabled = false
  try {
    enabled = new URLSearchParams(location.search).get(AUTOPLAY_PARAM) === '1'
  } catch {}
  if (!enabled) return

  let done = false
  const followFirstResult = () => {
    if (done) return
    const link = document.querySelector<HTMLAnchorElement>('a[href*="/watch?v="]')
    if (!link) return
    done = true
    link.click()
  }
  const schedule = () => {
    if (done) return
    requestAnimationFrame(followFirstResult)
  }

  document.addEventListener('yt-navigate-finish', schedule)
  window.addEventListener('yt-navigate-finish', schedule)
  document.addEventListener('DOMContentLoaded', schedule)
  setTimeout(followFirstResult, 1500)
  setTimeout(followFirstResult, 4000)
  const observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, { childList: true, subtree: true })
}
