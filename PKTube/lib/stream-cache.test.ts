import { describe, expect, it } from 'bun:test'
import { sanitizeStreamBufferMinutes, sanitizeStreamCacheMb, sanitizeStreamPrefetchMinutes } from './stream-cache'

describe('stream buffer and cache settings', () => {
  it('keeps only the offered buffer minutes and defaults to 5', () => {
    expect(sanitizeStreamBufferMinutes(undefined)).toBe(5)
    expect(sanitizeStreamBufferMinutes(30)).toBe(30)
    expect(sanitizeStreamBufferMinutes(7)).toBe(5)
    expect(sanitizeStreamBufferMinutes('20')).toBe(20)
  })

  it('keeps only the offered cache sizes and defaults to off', () => {
    expect(sanitizeStreamCacheMb(undefined)).toBe(0)
    expect(sanitizeStreamCacheMb(1024)).toBe(1024)
    expect(sanitizeStreamCacheMb(1)).toBe(0)
    expect(sanitizeStreamCacheMb('512')).toBe(512)
  })

  it('prefetch starts after the watched minutes, 0 keeps it off', () => {
    expect(sanitizeStreamPrefetchMinutes(undefined)).toBe(10)
    expect(sanitizeStreamPrefetchMinutes(0)).toBe(0)
    expect(sanitizeStreamPrefetchMinutes(5)).toBe(5)
    expect(sanitizeStreamPrefetchMinutes(7)).toBe(10)
  })
})
