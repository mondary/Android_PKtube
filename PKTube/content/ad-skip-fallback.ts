// Last resort when YouTube still renders a skippable ad despite response
// filtering. Never touch the video timeline or a non-ad control.
export function skipVisibleAd(doc: Document, enabled: boolean) {
  if (!enabled) return
  const player = doc.querySelector('.ad-showing, .ad-interrupting')
  if (!player) return
  const button = player.querySelector<HTMLButtonElement>(
    '.ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-skip-ad-button',
  )
  if (button && !button.disabled && button.getClientRects().length > 0) button.click()
}

export function installAdSkipFallback() {
  let scheduled = false
  const check = () => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      skipVisibleAd(document, window.NouTube?.getSettings?.()?.blockAds !== false)
    })
  }
  const observer = new MutationObserver(check)
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  check()
}
