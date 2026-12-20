// Reuse the phone's YouTube response filtering, without injecting its mobile UI.
// The no-ad request rewrite is deliberately not enabled: it can break playback.
import { intercept } from '../../PKTube/content/intercept'
import { installAdSkipFallback } from '../../PKTube/content/ad-skip-fallback'
import { installTvJsonFilter } from './tv-json'
import { readCastAudio } from '../../PKTube/content/cast-audio'
import { readCastCaptions } from '../../PKTube/content/cast-captions'
import { presentCaptions } from './remote-captions'

// The receiver's watch script uses the same language IDs as the phone.
Object.assign(window, {
  __pkCastAudio: readCastAudio,
  __pkCastCaptions: readCastCaptions,
  __pkPresentCaptions: presentCaptions,
})

try {
  installTvJsonFilter()
  intercept()
} catch (error) {
  console.warn('PKTube TV: YouTube response filter unavailable', error)
}

function installSkip() {
  if (!document.documentElement) return
  try {
    installAdSkipFallback()
  } catch (error) {
    console.warn('PKTube TV: skip fallback unavailable', error)
  }
}

if (document.documentElement) installSkip()
else document.addEventListener('DOMContentLoaded', installSkip, { once: true })
