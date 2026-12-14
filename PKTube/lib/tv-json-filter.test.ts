import { expect, it } from 'bun:test'
import { installTvJsonFilter } from '../../PKTubeTV/adblock/tv-json'

it('filters TV JSON and preserves parsing of ordinary data and revivers', () => {
  const json = { parse: JSON.parse } as JSON
  installTvJsonFilter(json)
  expect(json.parse('{"videoDetails":{"videoId":"a"},"adSlots":[{}]}')).toEqual({ videoDetails: { videoId: 'a' } })
  expect(json.parse('{"contents":{"tvBrowseRenderer":{"items":[{"adSlotRenderer":{}},{"videoRenderer":{}}]}}}'))
    .toEqual({ contents: { tvBrowseRenderer: { items: [{ videoRenderer: {} }] } } })
  expect(json.parse('{"value":2}', (key, value) => key === 'value' ? value * 2 : value)).toEqual({ value: 4 })
  expect(() => json.parse('{')).toThrow()
})
