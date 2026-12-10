// Choices for the stream player's forward buffer (minutes kept ready) and its
// optional LRU disk cache (megabytes of downloaded data kept on disk).
export const streamBufferChoices = [1, 2, 5, 10, 20, 30]
export const streamCacheChoices = [0, 512, 1024, 2048]
// Watched minutes before a whole progressive stream starts downloading to the
// disk cache in the background. 0 keeps the feature off.
export const streamPrefetchChoices = [0, 5, 10, 20]

export function sanitizeStreamBufferMinutes(value: unknown) {
  const minutes = Number(value)
  return streamBufferChoices.includes(minutes) ? minutes : 5
}

export function sanitizeStreamCacheMb(value: unknown) {
  const mb = Number(value)
  return streamCacheChoices.includes(mb) ? mb : 0
}

export function sanitizeStreamPrefetchMinutes(value: unknown) {
  const minutes = Number(value)
  return streamPrefetchChoices.includes(minutes) ? minutes : 10
}
