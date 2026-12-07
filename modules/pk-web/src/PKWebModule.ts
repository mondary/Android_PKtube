import type { ExtensionUpdate, InstalledExtension, VideoPlayerResult } from './PKWeb.types'

const unavailable = (name: string) => Promise.reject(new Error(`${name} is only available on Android`))

/* Keeps the imports valid on the other platforms, where the Firefox engine is absent. */
class PKWebModule {
  playVideo(_url: string, _referer: string, _userAgent: string, _cookies: string, _resizeMode: string, _canChooseStream: boolean): Promise<VideoPlayerResult> {
    return unavailable('playVideo')
  }
  setFullscreenBars(_hidden: boolean): Promise<void> {
    return Promise.resolve()
  }
  setPreferredColorScheme(_scheme: 'light' | 'dark' | 'system'): Promise<void> {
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
