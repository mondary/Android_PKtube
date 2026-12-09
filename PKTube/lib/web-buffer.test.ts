import { describe, expect, it } from 'bun:test'
import { bufferedRanges } from './web-buffer'

describe('bufferedRanges', () => {
  it('keeps disjoint loaded ranges without painting gaps', () => {
    expect(bufferedRanges([[0, 20], [50, 80]], 100)).toEqual([[0, 20], [50, 80]])
  })
  it('clamps to the finite duration and discards invalid ranges', () => {
    expect(bufferedRanges([[-5, 10], [90, 120], [20, 10], [0, Infinity], ['0', 2]], 100))
      .toEqual([[0, 10], [90, 100]])
    expect(bufferedRanges([[0, 20]], Infinity)).toEqual([])
    expect(bufferedRanges(null, 10)).toEqual([])
  })
})
