import { describe, expect, it } from 'bun:test'
import { toWebAddress } from './web'

describe('toWebAddress', () => {
  it('keeps addresses and completes bare domains', () => {
    expect(toWebAddress('https://example.com/watch?v=1')).toBe('https://example.com/watch?v=1')
    expect(toWebAddress(' example.com/path ')).toBe('https://example.com/path')
  })

  it('searches for anything that is not an address', () => {
    expect(toWebAddress('chat noir')).toBe('https://www.google.com/search?q=chat%20noir')
    expect(toWebAddress('')).toBe('https://www.google.com/')
  })
})
