import { describe, expect, test } from 'bun:test'
import { browserTabs, requestedTab } from './web-tab-routing'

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
