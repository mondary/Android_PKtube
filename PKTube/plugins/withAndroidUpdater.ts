import { ConfigPlugin, withDangerousMod } from '@expo/config-plugins'
import { withAndroidManifest } from '@expo/config-plugins/build/plugins/android-plugins.js'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * PKTube updater plumbing:
 * - REQUEST_INSTALL_PACKAGES so Android lets the app hand an APK to the installer
 * - a private FileProvider so the downloaded APK can be exposed as a content:// URI
 * - the cache path the updater writes the APK to
 */
const withUpdaterManifest: ConfigPlugin = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest
    const packageName = config.android?.package ?? 'com.mondary.pktube'

    manifest['uses-permission'] = manifest['uses-permission'] ?? []
    const hasInstallPermission = manifest['uses-permission'].some(
      (entry: any) => entry.$?.['android:name'] === 'android.permission.REQUEST_INSTALL_PACKAGES',
    )
    if (!hasInstallPermission) {
      manifest['uses-permission'].push({
        $: { 'android:name': 'android.permission.REQUEST_INSTALL_PACKAGES' },
      })
    }

    const application = manifest.application?.[0]
    if (application) {
      application.provider = application.provider ?? []
      const authority = `${packageName}.updater`
      const hasProvider = application.provider.some(
        (entry: any) => entry.$?.['android:authorities'] === authority,
      )
      if (!hasProvider) {
        application.provider.push({
          $: {
            'android:name': 'androidx.core.content.FileProvider',
            'android:authorities': authority,
            'android:exported': 'false',
            'android:grantUriPermissions': 'true',
          },
          'meta-data': [
            {
              $: {
                'android:name': 'android.support.FILE_PROVIDER_PATHS',
                'android:resource': '@xml/pktube_updater_paths',
              },
            },
          ],
        })
      }
    }

    return config
  })

const withUpdaterPaths: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      const xmlDir = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml')
      await mkdir(xmlDir, { recursive: true })
      await writeFile(
        path.join(xmlDir, 'pktube_updater_paths.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<paths>\n  <cache-path name="pktube-updates" path="." />\n</paths>\n`,
      )
      return config
    },
  ])

const withAndroidUpdater: ConfigPlugin = (config) => withUpdaterPaths(withUpdaterManifest(config))

export default withAndroidUpdater
