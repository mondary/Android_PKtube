import { ConfigPlugin } from '@expo/config-plugins'
import { withAndroidManifest } from '@expo/config-plugins/build/plugins/android-plugins.js'

/**
 * PKTube casting plumbing. PKTube talks to the receivers itself (CASTV2 over
 * TLS, DIAL over HTTP, discovery through NsdManager and SSDP), so no Cast SDK
 * options provider is needed; what the network code needs is:
 * - the local network permission Android 16 asks for before any LAN access
 * - the multicast permission, for the SSDP search that finds DIAL televisions
 */
const withCastManifest: ConfigPlugin = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest
    const wanted = [
      'android.permission.ACCESS_LOCAL_NETWORK',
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
