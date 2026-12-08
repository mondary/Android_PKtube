import { ConfigPlugin } from '@expo/config-plugins'
import { withAndroidManifest } from '@expo/config-plugins/build/plugins/android-plugins.js'

/**
 * PKTube Chromecast plumbing:
 * - the Cast SDK's OptionsProvider, without which CastContext refuses to start
 *   and the chooser never lists a device
 * - the local network permission Android 16 asks for before mDNS discovery
 */
const withCastManifest: ConfigPlugin = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest

    manifest['uses-permission'] = manifest['uses-permission'] ?? []
    const hasLocalNetwork = manifest['uses-permission'].some(
      (entry: any) => entry.$?.['android:name'] === 'android.permission.ACCESS_LOCAL_NETWORK',
    )
    if (!hasLocalNetwork) {
      manifest['uses-permission'].push({
        $: { 'android:name': 'android.permission.ACCESS_LOCAL_NETWORK' },
      })
    }

    const application = manifest.application?.[0]
    if (application) {
      application['meta-data'] = application['meta-data'] ?? []
      const key = 'com.google.android.gms.cast.framework.OPTIONS_PROVIDER_CLASS_NAME'
      const hasProvider = application['meta-data'].some(
        (entry: any) => entry.$?.['android:name'] === key,
      )
      if (!hasProvider) {
        application['meta-data'].push({
          $: {
            'android:name': key,
            'android:value': 'expo.modules.pkweb.PKCastOptionsProvider',
          },
        })
      }
    }

    return config
  })

export default withCastManifest
