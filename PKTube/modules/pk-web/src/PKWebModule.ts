import type {
  CastDevice,
  CastResult,
  CastStatus,
  ExtensionUpdate,
  InstalledExtension,
  VideoPlayerResult,
  VideoSource,
} from './PKWeb.types'

export type { CastDevice, CastStatus }

const unavailable = (name: string) => Promise.reject(new Error(`${name} is only available on Android`))

/* Keeps the imports valid on the other platforms, where the Firefox engine is absent. */
class PKWebModule {
  castSupported = false

  playVideo(
    _sources: VideoSource[],
    _initialIndex: number,
    _zoom: number,
    _bufferMinutes?: number,
    _cacheMb?: number,
    _prefetchMinutes?: number,
    _options?: {
      startPositionMs?: number
      miniX?: number
      miniY?: number
      gestures?: boolean
      gestureLeftEnd?: number
      gestureRightStart?: number
      gestureLeftAction?: 'brightness' | 'volume' | 'none'
      gestureRightAction?: 'brightness' | 'volume' | 'none'
      gestureHud?: 'center' | 'sides' | 'top'
      gestureSensitivity?: number
      speedMode?: 'cycle' | 'all'
      showQuality?: boolean
      showZoom?: boolean
      pageTitle?: string
    },
  ): Promise<VideoPlayerResult> {
    return unavailable('playVideo')
  }
  closeVideo(): Promise<void> {
    return Promise.resolve()
  }
  castDevices(): Promise<CastDevice[]> {
    return Promise.resolve([])
  }
  castScan(_start: boolean): Promise<void> {
    return Promise.resolve()
  }
  castVideo(
    _url: string,
    _title: string,
    _positionMs: number,
    _rate: number,
    _deviceId?: string,
    _referer?: string,
    _userAgent?: string,
    _cookies?: string,
  ): Promise<CastResult> {
    return Promise.resolve({ started: false, reason: 'unavailable' })
  }
  castYouTube(
    _videoId: string,
    _title: string,
    _positionSec: number,
    _listId: string,
    _deviceId: string,
    _audio: string,
  ): Promise<CastResult> {
    return Promise.resolve({ started: false, reason: 'unavailable' })
  }
  castTrack(_source: string, _kind: 'audio' | 'subtitles', _trackId: string): Promise<boolean> {
    return Promise.resolve(false)
  }
  castStatus(): Promise<CastStatus> {
    return Promise.resolve({ connected: false })
  }
  castControl(_action: string, _value: number): Promise<boolean> {
    return Promise.resolve(false)
  }
  openWebVideoCaster(_url: string, _title: string, _referer: string, _userAgent: string): Promise<boolean> {
    return unavailable('openWebVideoCaster')
  }
  setFullscreenBars(_hidden: boolean): Promise<void> {
    return Promise.resolve()
  }
  setPreferredColorScheme(_scheme: 'light' | 'dark' | 'system'): Promise<void> {
    return Promise.resolve()
  }
  pauseAllVideos(): Promise<void> {
    return Promise.resolve()
  }
  pauseNativePlayer(): Promise<void> {
    return Promise.resolve()
  }

  listExtensions(): Promise<InstalledExtension[]> {
    return Promise.resolve([])
  }

  ensureExtension(_url: string, _id: string): Promise<boolean> {
    return Promise.resolve(false)
  }

  installExtension(_url: string): Promise<InstalledExtension> {
    return unavailable('installExtension')
  }

  uninstallExtension(_id: string): Promise<boolean> {
    return unavailable('uninstallExtension')
  }

  enableExtension(_id: string): Promise<boolean> {
    return unavailable('enableExtension')
  }

  disableExtension(_id: string): Promise<boolean> {
    return unavailable('disableExtension')
  }

  updateExtensions(): Promise<ExtensionUpdate[]> {
    return Promise.resolve([])
  }
}

export default new PKWebModule()
