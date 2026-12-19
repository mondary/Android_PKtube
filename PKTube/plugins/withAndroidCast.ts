import { ConfigPlugin } from '@expo/config-plugins'
import { withAndroidManifest } from '@expo/config-plugins/build/plugins/android-plugins.js'

/**
 * PKTube casting plumbing. PKTube talks to the receivers itself (CASTV2 over
 * TLS, DIAL over HTTP, discovery through NsdManager and SSDP), so no Cast SDK
 * options provider is needed; what the network code needs is:
 * - multicast for Cast, DIAL and DLNA discovery
 * - Wi-Fi state for the lock held during playback
 * For target SDK 36, INTERNET grants LAN access. ACCESS_LOCAL_NETWORK and
 * its runtime prompt apply only once we target SDK 37.
 */
const withCastManifest: ConfigPlugin = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest
    const wanted = [
      'android.permission.CHANGE_WIFI_MULTICAST_STATE',
      'android.permission.ACCESS_WIFI_STATE',
    ]
    manifest['uses-permission'] = manifest['uses-permission'] ?? []
    for (const name of wanted) {
      const has = manifest['uses-permission'].some(
        (entry: any) => entry.$?.['android:name'] === name,
      )
      if (!has) {
        manifest['uses-permission'].push({ $: { 'android:name': name } })
      }
    }
    return config
  })

export default withCastManifest
