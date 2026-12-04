import { useEffect } from 'react'
import { useObserveEffect } from '@legendapp/state/react'
import { history$ } from '@/states/history'
import { bookmarks$ } from '@/states/bookmarks'
import { settings$ } from '@/states/settings'
import { getPageType } from '@/lib/page-type'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { isAndroid } from './utils'

type MediaLibraryItem = {
  source: 'history' | 'library'
  id: string
  title: string
  subtitle?: string
  thumbnail?: string
  url: string
}

const snapshot = (): MediaLibraryItem[] => [
  ...history$.bookmarks.get().slice(0, 100).map((entry) => ({
    source: 'history' as const,
    id: entry.id,
    title: entry.title || 'Vidéo',
    subtitle: 'Historique',
    thumbnail: entry.thumbnail,
    url: entry.url,
  })),
  ...bookmarks$.bookmarks
    .get()
    .filter((entry) => {
      if (entry.json.deleted) return false
      const type = getPageType(entry.url)?.type
      return type === 'watch' || type === 'playlist' || type === 'shorts'
    })
    .slice(0, 100)
    .map((entry) => ({
      source: 'library' as const,
      id: entry.id,
      title: entry.title || 'Vidéo',
      subtitle: 'Bibliothèque',
      thumbnail: entry.json.thumbnail,
      url: entry.url,
    })),
]

const push = () => {
  if (!isAndroid) return
  const set = (NouTubeViewModule as { setMediaLibrary?: (json: string) => void }).setMediaLibrary
  if (typeof set === 'function') {
    set(JSON.stringify(snapshot()))
  }
}

let pushTimer: ReturnType<typeof setTimeout> | undefined

const schedulePush = () => {
  clearTimeout(pushTimer)
  pushTimer = setTimeout(push, 1000)
}

/** Keeps the native media browser (Android Auto) in step with the local library. */
export function useMediaLibrarySync() {
  useEffect(() => push(), [])
  useObserveEffect(history$.bookmarks, schedulePush)
  useObserveEffect(bookmarks$.bookmarks, schedulePush)
  useObserveEffect(settings$.keepHistory, schedulePush)
}
