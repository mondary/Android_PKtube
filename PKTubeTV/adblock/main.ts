// Reuse the phone's YouTube response filtering, without injecting its mobile UI.
// The no-ad request rewrite is deliberately not enabled: it can break playback.
import { intercept } from '../../PKTube/content/intercept'
import { installAdSkipFallback } from '../../PKTube/content/ad-skip-fallback'
import { installTvJsonFilter } from './tv-json'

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
