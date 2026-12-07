import { ConfigPlugin, withAndroidManifest } from 'expo/config-plugins'

/**
 * PKTube plays the media the user asked for, including the plain-HTTP streams
 * many sites still serve (VLC and Web Video Caster do the same). The browser
 * already loads such pages; without this flag Media3 alone was blocked, which
 * looked like "the stream cannot play".
 */
const withCleartextTraffic: ConfigPlugin = (config) =>
  withAndroidManifest(config, (next) => {
    const application = next.modResults.manifest.application?.[0]
    if (application) {
      application.$['android:usesCleartextTraffic'] = 'true'
    }
    return next
  })

export default withCleartextTraffic
