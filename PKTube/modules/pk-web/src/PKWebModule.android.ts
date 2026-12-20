import { requireNativeModule } from 'expo'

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

type PlayerEvent = { remove?: () => void }

declare class PKWebModule {
  /** False only where the platform has no network sockets at all. */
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
      /** Off turns the swipe gestures off, as the fullscreen gestures of YouTube. */
      gestures?: boolean
      /** The same zones as YouTube: where each side zone ends or starts, in percent of the width, and what it adjusts. */
      gestureLeftEnd?: number
      gestureRightStart?: number
      gestureLeftAction?: 'brightness' | 'volume' | 'none'
      gestureRightAction?: 'brightness' | 'volume' | 'none'
      /** Where the readout appears: "center", "sides" or "top". */
      gestureHud?: 'center' | 'sides' | 'top'
      gestureSensitivity?: number
      speedMode?: 'cycle' | 'all'
      showQuality?: boolean
      showZoom?: boolean
      pageTitle?: string
    },
  ): Promise<VideoPlayerResult>
  /** Closes the Android player, corner player included. */
  closeVideo(): Promise<void>
  /** The receivers found so far on the local network. */
  castDevices(): Promise<CastDevice[]>
  /** Starts or stops the mDNS and SSDP search. */
  castScan(start: boolean): Promise<void>
  castVideo(
    url: string,
    title: string,
    positionMs: number,
    rate: number,
    deviceId?: string,
    referer?: string,
    userAgent?: string,
    /** JSON: cookies, bufferMinutes, cacheMb and prefetchMinutes. */
    options?: string,
  ): Promise<CastResult>
  /** Sends a YouTube video to YouTube's own receiver (CASTV2) or application (DIAL) of the device. */
  castYouTube(videoId: string, title: string, positionSec: number, listId: string, deviceId: string, audio: string): Promise<CastResult>
  castTrack(source: string, kind: 'audio' | 'subtitles', trackId: string): Promise<boolean>
  castStatus(): Promise<CastStatus>
  castControl(action: string, value: number): Promise<boolean>
  openWebVideoCaster(url: string, title: string, referer: string, userAgent: string): Promise<boolean>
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

export default requireNativeModule<PKWebModule>('PKWeb')
