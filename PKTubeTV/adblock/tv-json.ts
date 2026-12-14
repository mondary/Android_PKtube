import { filterListResponse, filterPlayerResponse } from '../../PKTube/lib/intercept'

/** Covers TV payloads parsed by the page outside fetch/XHR response readers. */
export function installTvJsonFilter(json: JSON = JSON) {
  const original = json.parse
  json.parse = function (text: string, reviver?: (this: any, key: string, value: any) => any) {
    const result = original.call(this, text, reviver)
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result
    try {
      if ('adPlacements' in result || 'adSlots' in result || 'playerAds' in result) {
        filterPlayerResponse(result, { blockAds: true })
      }
      if (result.contents?.tvBrowseRenderer || result.continuationContents) {
        filterListResponse(result, undefined, { blockAds: true })
      }
    } catch {
      // An unfamiliar TV payload must not prevent playback.
    }
    return result
  }
}
