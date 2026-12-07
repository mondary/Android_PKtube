import { requireNativeModule } from 'expo'

import type { ExtensionUpdate, InstalledExtension, VideoPlayerResult } from './PKWeb.types'

declare class PKWebModule {
  playVideo(url: string, referer: string, userAgent: string, cookies: string, resizeMode: string, canChooseStream: boolean): Promise<VideoPlayerResult>
  setFullscreenBars(hidden: boolean): Promise<void>
  setPreferredColorScheme(scheme: 'light' | 'dark' | 'system'): Promise<void>
  listExtensions(): Promise<InstalledExtension[]>
  ensureExtension(url: string, id: string): Promise<boolean>
  installExtension(url: string): Promise<InstalledExtension>
  uninstallExtension(id: string): Promise<boolean>
  enableExtension(id: string): Promise<boolean>
  disableExtension(id: string): Promise<boolean>
  updateExtensions(): Promise<ExtensionUpdate[]>
}

export default requireNativeModule<PKWebModule>('PKWeb')
