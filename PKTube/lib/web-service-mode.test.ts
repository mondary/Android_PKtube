import { describe, expect, it } from 'bun:test'
import { isChromelessService } from './web-service-mode'

describe('isChromelessService', () => {
  it.each([
    'https://www.facebook.com/',
    'https://m.facebook.com/',
    'https://www.instagram.com/',
    'https://x.com/',
  ])('hides browser controls for %s', (url) => {
    expect(isChromelessService(url)).toBe(true)
  })

  it.each([
    undefined,
    '',
    'https://music.youtube.com/',
    'https://stream.example.com/',
    'not a URL',
  ])('keeps browser controls for %s', (url) => {
    expect(isChromelessService(url)).toBe(false)
  })
})
