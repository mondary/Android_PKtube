import { requireNativeModule } from 'expo'

import type { CastResult, ExtensionUpdate, InstalledExtension, VideoPlayerResult, VideoSource } from './PKWeb.types'

type PlayerEvent = { remove?: () => void }

declare class PKWebModule {
  /** False in the FOSS build, which ships without Google Play Services. */
  castSupported: boolean
  playVideo(
    sources: VideoSource[],
    initialIndex: number,
    zoom: number,
    bufferMinutes?: number,
    cacheMb?: number,
    prefetchMinutes?: number,
    options?: {
      startPositionMs?: number
      miniX?: number
      miniY?: number
      gestureHud?: 'center' | 'sides'
      gestureSensitivity?: number
      speedMode?: 'cycle' | 'all'
      showQuality?: boolean
      showZoom?: boolean
      pageTitle?: string
    },
  ): Promise<VideoPlayerResult>
  /** Closes the Android player, corner player included. */
  closeVideo(): Promise<void>
  castVideo(url: string, title: string, positionMs: number, rate: number): Promise<CastResult>
  castStatus(): Promise<CastStatus>
  castControl(action: string, value: number): Promise<boolean>
  setFullscreenBars(hidden: boolean): Promise<void>
  setPreferredColorScheme(scheme: 'light' | 'dark' | 'system'): Promise<void>
  pauseAllVideos(): Promise<void>
  pauseNativePlayer(): Promise<void>
  listExtensions(): Promise<InstalledExtension[]>
  ensureExtension(url: string, id: string): Promise<boolean>
  installExtension(url: string): Promise<InstalledExtension>
  uninstallExtension(id: string): Promise<boolean>
  enableExtension(id: string): Promise<boolean>
  disableExtension(id: string): Promise<boolean>
  updateExtensions(): Promise<ExtensionUpdate[]>
  /** "playerProgress" or "playerMiniPosition", while the Android player is open. */
  addListener(eventName: string, listener: (payload: any) => void): PlayerEvent
}

export type CastStatus = {
  connected: boolean
  loaded?: boolean
  device?: string
  title?: string
  url?: string
  playing?: boolean
  position?: number
  duration?: number
  seekable?: boolean
  rateSupported?: boolean
  rate?: number
  volume?: number
  muted?: boolean
  volumeSupported?: boolean
  muteSupported?: boolean
}

export default requireNativeModule<PKWebModule>('PKWeb')
