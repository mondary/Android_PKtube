// The speeds PKTube's buttons offer: normal speed to double speed, in four
// steps. The speed gesture (lib/player-gestures.ts) is not bound to them: it
// follows the finger to the nearest 0.001×.
// Slow motion (below 1×) and anything past 2× are deliberately left out.
export const playbackRates = [1, 1.25, 1.5, 1.75, 2]

export function formatPlaybackRate(rate: number) {
  return `${rate.toFixed(3).replace(/\.?0+$/, '')}x`
}

// Rates saved by an older release (0.5×, 4×) fall back to the closest speed
// still offered, so a removed speed does not linger in the menu.
export function normalizePlaybackRate(rate: number) {
  if (!Number.isFinite(rate)) {
    return 1
  }
  if (rate >= playbackRates[0] && rate <= playbackRates[playbackRates.length - 1]) {
    return rate
  }
  return rate < playbackRates[0] ? playbackRates[0] : playbackRates[playbackRates.length - 1]
}

// A speed the gesture set between two steps (1.27×, say), or one YouTube's own
// speed slider handed out (1.15), persists like any other. Splicing the current
// one in keeps it visible and marked as selected instead of leaving every
// option looking unselected.
export function playbackRatesWith(rate: number) {
  if (!Number.isFinite(rate) || playbackRates.includes(rate)) {
    return playbackRates
  }
  return [...playbackRates, rate].sort((a, b) => a - b)
}
