import { expect, test } from 'bun:test'
import { refreshMobileHome } from '../content/home-refresh'

function mobilePage(url = 'https://m.youtube.com/') {
  const location = new URL(url)
  const page = Object.assign(new EventTarget(), { location })
  const navigateEnd = (href = location.href) => {
    page.dispatchEvent(new CustomEvent('state-navigateend', { detail: { href } }))
  }
  return { page: page as unknown as Window, location, navigateEnd }
}

test('refreshes Home through the router without adding a history entry or reloading the document', async () => {
  const { page, location, navigateEnd } = mobilePage('https://m.youtube.com/?app=m')
  let command: unknown
  page.addEventListener('navigate', (event) => {
    command = (event as CustomEvent).detail
    navigateEnd()
  })

  expect(await refreshMobileHome(page)).toBe(true)
  expect(command).toMatchObject({
    href: location.href,
    pushState: false,
    endpoint: { browseEndpoint: { browseId: 'FEwhat_to_watch' } },
  })
})

test('leaves subscriptions and YouTube Music refresh on their normal path', async () => {
  for (const url of ['https://m.youtube.com/feed/subscriptions', 'https://music.youtube.com/']) {
    const { page } = mobilePage(url)
    page.addEventListener('navigate', () => { throw new Error('Unexpected Home navigation') })
    expect(await refreshMobileHome(page)).toBe(false)
  }
})

test('does not report completion if the router is missing or the user navigates away', async () => {
  expect(await refreshMobileHome(mobilePage().page, 1)).toBe(false)

  const { page, location, navigateEnd } = mobilePage()
  page.addEventListener('navigate', () => {
    location.pathname = '/feed/subscriptions'
    navigateEnd()
  })
  expect(await refreshMobileHome(page)).toBe(false)
})
