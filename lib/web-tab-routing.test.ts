import { describe, expect, test } from 'bun:test'
import { browserTabs, isBrowserHome, requestedTab } from './web-tab-routing'

describe('isBrowserHome', () => {
  test('hides the home page during a direct-link handoff', () => {
    expect(isBrowserHome('about:blank', 'https://x.com', true)).toBe(false)
  })

  test('keeps the home page for an empty browser tab', () => {
    expect(isBrowserHome('about:blank', '', true)).toBe(true)
  })

  test('does not hide home for a pending URL while the browser is closed', () => {
    expect(isBrowserHome('about:blank', 'https://x.com', false)).toBe(true)
  })
})

const tabs = [
  { id: 'home', url: 'about:blank' },
  { id: 'social', url: 'https://x.com/home', service: 'https://x.com/' },
  { id: 'manual', url: 'https://x.com/' },
]

describe('separate browser and service tabs', () => {
  test('hides launcher social tabs without hiding manually opened websites', () => {
    expect(browserTabs(tabs).map((tab) => tab.id)).toEqual(['home', 'manual'])
  })
  test('opens the requested home or social service, never a different service', () => {
    expect(requestedTab(tabs, '', '')?.id).toBe('home')
    expect(requestedTab(tabs, 'https://x.com/', 'https://x.com/')?.id).toBe('social')
    expect(requestedTab(tabs, 'https://x.com/', '')?.id).toBe('manual')
    expect(requestedTab(tabs, '', 'https://www.facebook.com/')).toBeUndefined()
  })
})
