import { describe, expect, mock, test } from 'bun:test'
import { parseHTML } from 'linkedom'
import { installExternalLinks } from './external-links'

const page = new URL('https://m.youtube.com/watch?v=book')

function click(href: string, { trusted = true, handled = true, download = false } = {}) {
  const { window: dom, document } = parseHTML('<a><span>Read more</span></a>')
  const link = document.querySelector('a')!
  const url = new URL(href, page)
  link.setAttribute('href', href)
  if (download) link.setAttribute('download', '')
  for (const prop of ['href', 'origin', 'pathname', 'protocol'] as const) {
    Object.defineProperty(link, prop, { value: url[prop] })
  }

  const openExternalLink = mock(() => handled)
  const addEventListener = mock((_name: string, _listener: (event: MouseEvent) => void, _capture: boolean) => {})
  const win = {
    isAndroid: true,
    NouTubeToken: 'top-frame',
    NouTubeI: { openExternalLink },
    addEventListener,
    get top(): object { return this },
  }
  const globals = { window: win, location: page, HTMLAnchorElement: dom.HTMLAnchorElement }
  const previous = Object.entries(globals).map(([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }

  const preventDefault = mock(() => {})
  const stopImmediatePropagation = mock(() => {})
  try {
    installExternalLinks()
    const [type, listener, capture] = addEventListener.mock.calls[0]!
    expect([type, capture]).toEqual(['click', true])
    listener({
      isTrusted: trusted,
      cancelable: true,
      button: 0,
      composedPath: () => [link.firstChild, link],
      preventDefault,
      stopImmediatePropagation,
    } as unknown as MouseEvent)
  } finally {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
  return { openExternalLink, preventDefault, stopImmediatePropagation }
}

describe('YouTube links on Android', () => {
  test('handles nested anchor clicks before the site for wrapped and direct URLs', () => {
    for (const href of ['/redirect?q=https%3A%2F%2Fbooks.example%2Fcomic', 'https://books.example/comic']) {
      const { openExternalLink, preventDefault, stopImmediatePropagation } = click(href)
      expect(openExternalLink).toHaveBeenCalledWith('top-frame', new URL(href, page).href)
      expect(preventDefault).toHaveBeenCalledTimes(1)
      expect(stopImmediatePropagation).toHaveBeenCalledTimes(1)
    }
  })

  test('leaves normal video navigation, downloads, and synthetic clicks alone', () => {
    for (const [href, options] of [
      ['/watch?v=next', {}],
      ['https://books.example/comic', { download: true }],
      ['https://books.example/comic', { trusted: false }],
    ] as const) {
      const { openExternalLink, preventDefault } = click(href, options)
      expect(openExternalLink).not.toHaveBeenCalled()
      expect(preventDefault).not.toHaveBeenCalled()
    }
  })

  test('does not swallow the click when native handling declines it', () => {
    const { openExternalLink, preventDefault } = click('https://www.youtube.com/watch?v=next', { handled: false })
    expect(openExternalLink).toHaveBeenCalledTimes(1)
    expect(preventDefault).not.toHaveBeenCalled()
  })
})
