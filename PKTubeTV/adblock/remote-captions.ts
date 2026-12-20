let mirror: { source: HTMLElement; text: HTMLElement; observer: MutationObserver } | undefined

/** The video's popover hides the sibling YouTube caption windows. Mirror only
 * their rendered text; YouTube retains ownership of timing, styling and nodes. */
export function presentCaptions(player: HTMLElement, frame: HTMLElement | null): void {
  const source = frame && (player.querySelector<HTMLElement>(
    '#ytp-caption-window-container, .ytp-caption-window-container',
  ) ?? player.querySelector<HTMLElement>('.caption-window, .captions-text'))
  if (mirror) {
    if (mirror.source === source && mirror.text.parentElement === frame) return
    mirror.observer.disconnect()
    mirror.text.remove()
    mirror = undefined
  }
  if (!frame || !source || frame.contains(source)) return

  const text = document.createElement('div')
  text.dir = 'auto'
  text.hidden = true
  text.style.cssText = `
    position:absolute; bottom:max(10.5%,env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%); z-index:2;
    width:max-content; max-width:92%; pointer-events:none; padding:.1em .3em;
    font:500 4.5vmin/1.25 sans-serif; text-align:center; white-space:pre-line;
    overflow-wrap:anywhere; color:white; background:rgba(0,0,0,.8);`
  const update = () => {
    const cue = source.getClientRects().length ? source.innerText.trim() : ''
    if (text.textContent === cue) return
    text.textContent = cue
    text.hidden = !cue
  }
  const observer = new MutationObserver(update)
  observer.observe(source, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['class', 'style', 'hidden'],
  })
  update()
  frame.appendChild(text)
  mirror = { source, text, observer }
}
