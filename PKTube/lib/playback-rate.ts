// The speeds PKTube offers everywhere: normal speed to double speed, in tenths
// so the speed gesture can stop on the one the viewer wants.
// Slow motion (below 1×) and anything past 2× are deliberately left out.
export const playbackRates = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2]

export function formatPlaybackRate(rate: number) {
  return `${rate.toFixed(2).replace(/\.?0+$/, '')}x`
}

// Rates saved by an older release (0.5×, 4×) fall back to the closest speed
// still offered, so a removed speed does not linger in the menu.
export function normalizePlaybackRate(rate: number) {
  if (!Number.isFinite(rate)) {
    return 1
  }
  if (playbackRates.includes(rate)) {
    return rate
  }
  if (rate >= playbackRates[0] && rate <= playbackRates[playbackRates.length - 1]) {
    return rate
  }
  return rate < playbackRates[0] ? playbackRates[0] : playbackRates[playbackRates.length - 1]
}

// YouTube's own speed slider hands out rates that are not on the list above
// (1.15, say), and those persist like any other. Splicing the current one in
// keeps it visible and marked as selected instead of leaving every option
// looking unselected.
export function playbackRatesWith(rate: number) {
  if (!Number.isFinite(rate) || playbackRates.includes(rate)) {
    return playbackRates
  }
  return [...playbackRates, rate].sort((a, b) => a - b)
}
