import AsyncStorage from '@react-native-async-storage/async-storage'

const PREFIX = 'web-site-preview:'
const INDEX = 'web-site-preview-index'
const MAX_PREVIEWS = 40

// These are local screenshots, not part of settings sync or a remote screenshot service.
export async function readSitePreview(url: string): Promise<string | null> {
  return AsyncStorage.getItem(PREFIX + url)
}

let writes = Promise.resolve()
export function saveSitePreview(url: string, image: string): Promise<void> {
  writes = writes.catch(() => {}).then(async () => {
    const raw = await AsyncStorage.getItem(INDEX)
    let index: string[] = []
    try {
      const parsed = JSON.parse(raw || '[]')
      if (Array.isArray(parsed)) index = parsed.filter((item): item is string => typeof item === 'string')
    } catch { /* Start a fresh cache index. */ }
    const next = [url, ...index.filter((item) => item !== url)]
    const removed = next.splice(MAX_PREVIEWS)
    await AsyncStorage.setItem(PREFIX + url, image)
    await AsyncStorage.setItem(INDEX, JSON.stringify(next))
    if (removed.length) await AsyncStorage.multiRemove(removed.map((item) => PREFIX + item))
  })
  return writes
}
