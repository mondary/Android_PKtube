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
  setPipCandidate(id: string, playing: boolean, enabled: boolean): Promise<void>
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
}

export type CastResult = {
  started: boolean
  /** chooser: the device picker is open; connected: the media was sent. */
  reason: 'connected' | 'chooser' | 'unsupported' | 'unavailable'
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
      ended?: boolean
    }
  }) => void
}
