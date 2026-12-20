import type { CastVoice } from '../../../content/cast-audio'

export type PKWebState = {
  url: string
  title: string
  loading: boolean
  progress: number
  canGoBack: boolean
  canGoForward: boolean
  fullscreen: boolean
  desktop: boolean
}

export type PKWebViewRef = {
  thumbnail(): Promise<string>
  controlVideo(id: string, action: string, value: number): Promise<boolean>
  pauseOtherVideos(): Promise<void>
  loadUrl(url: string): Promise<void>
  goBack(): Promise<void>
  goForward(): Promise<void>
  reload(): Promise<void>
  stop(): Promise<void>
  exitFullscreen(): Promise<void>
  setDesktopMode(enabled: boolean): Promise<void>
}

export type VideoSource = {
  url: string
  label?: string
  referer?: string
  cookies?: string
  userAgent?: string
}

export type VideoPlayerResult = {
  started: boolean
  /** Picture zoom kept by the player, 0 (whole picture) to 100 (cropped to cover). */
  zoom: number
  /** The stream that was playing at the end: the user may have switched in the quality pill. */
  index: number
  /** Where the stream stopped and how long it is; 0 for a live stream or one that never started. */
  positionMs: number
  durationMs: number
}

export type CastResult = {
  started: boolean
  /** connected: the receiver took the media; unsupported: nothing to cast; failed: see error. */
  reason: 'connected' | 'unsupported' | 'unavailable' | 'failed'
  /** Which step of the chain gave up (connect, launch, screen, lounge, dial, load, nodevice, nocast). */
  error?: string
}

export type CastDevice = {
  id: string
  name: string
  model: string
  manufacturer: string
  /** Speaks CASTV2: plays PK Vidéocaster streams and YouTube's receiver. */
  cast: boolean
  /** YouTube over DIAL: televisions without a Cast receiver (VIDAA, Tizen, webOS). */
  dial: boolean
  /** DLNA MediaRenderer with an AVTransport control endpoint. */
  dlna: boolean
  /** Dedicated PKTube TV pairing endpoint, independent of Google Cast. */
  pkTv?: boolean
}

export type CastStatus = {
  connected: boolean
  /** youtube: YouTube's receiver plays a video of the app; media: a stream on the default receiver. */
  mode?: 'youtube' | 'media'
  transport?: 'Cast' | 'DIAL' | 'DLNA' | 'YouTube TV' | 'PKTube TV'
  loaded?: boolean
  device?: string
  /** The device in use, so another video can go to it without the picker. */
  deviceId?: string
  title?: string
  url?: string
  /** The video sent to YouTube's receiver, before the receiver reports its own media status. */
  videoId?: string
  /** The receiver is filling its buffer: the remote shows a spinner instead of a frozen time. */
  buffering?: boolean
  /** Which step of the last attempt gave up (connect, launch, screen, lounge, dial, load). */
  error?: string
  playing?: boolean
  position?: number
  duration?: number
  seekable?: boolean
  /** Bounds in milliseconds, reported by Cast receivers that allow seeking in a live stream. */
  seekStart?: number
  seekEnd?: number
  rate?: number
  /** Speeds offered for this session, including normal playback. */
  rates?: number[]
  volume?: number
  muted?: boolean
  volumeSupported?: boolean
  muteSupported?: boolean
  volumeLocked?: boolean
  volumePending?: boolean
  playerVolume?: boolean
  ratePending?: boolean
  rateUnconfirmed?: boolean
  seekPending?: boolean
  /** Maximum video heights offered by the receiver, in pixels (ascending). */
  videoQualities?: number[]
  /** Selected video cap in pixels; 0 lets the receiver adapt automatically. */
  videoQuality?: number
  /** Current video height actually being decoded by the receiver. */
  videoHeight?: number
  /** Media buffered ahead of the current position on the receiver, in milliseconds. */
  bufferAheadMs?: number
  audioTracks?: CastVoice[]
  audioTrackId?: string
  requestedAudioId?: string
  subtitleTracks?: { id: string; name: string }[]
  /** Empty string means Off; missing means the TV hasn't reported a selection. */
  subtitleTrackId?: string
  requestedSubtitleId?: string
  /** TV brightness for DLNA, video brightness for PKTube TV, normalized to 0..1. */
  brightness?: number
  /** -1 width, -2 height. Otherwise fit-to-fill on PKTube TV, percent on DLNA. */
  zoom?: number
  zoomLevels?: number[]
  zoomProgress?: number
}

export type InstalledExtension = {
  id: string
  name: string
  version: string
  description: string
  builtIn: boolean
}

export type ExtensionUpdate = {
  id: string
  name: string
  version: string
  error: string
}

export type PKWebViewProps = {
  style?: any
  ref?: React.Ref<any>
  onNavigate?: (event: { nativeEvent: PKWebState }) => void
  onOpenLink?: (event: { nativeEvent: { url: string } }) => void
  onMessage?: (event: {
    nativeEvent: {
      type: string
      name?: string
      url?: string
      title?: string
      direction?: string
      state?: string
      referer?: string
      cookies?: string
      userAgent?: string
      playing?: boolean
      muted?: boolean
    }
  }) => void
}
