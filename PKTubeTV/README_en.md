# PKTube TV — prototype

A separate Android TV prototype (`com.mondary.pktubetv`), independent from the phone app. The home screen opens YouTube TV or a list of websites in a WebView. It uses the parent project's Gradle wrapper and Android SDK.

From `PKTubeTV/`, build the development APK:

```sh
cd ../PKTube
bun build --target browser ../PKTubeTV/adblock/main.ts --outfile ../PKTubeTV/app/src/main/assets/youtube-adblock.js
cd ../PKTubeTV
../PKTube/android/gradlew -p . assembleDebug
```

The output is `app/build/outputs/apk/debug/app-debug.apk`. It is signed with a local development key and is not a published release.

TV releases follow the `tv-v<version>` channel: `../PKTube/android/gradlew -p . assembleRelease`, then `zipalign` and `apksigner` with the development keystore (`~/.android/debug.keystore`, alias `androiddebugkey`, password `android`), which must stay the one of the APK installed on the box. The APK is published as `PKTube-TV-<version>-arm64.apk` in the `tv-v<version>` GitHub release.

The home screen checks for updates **silently every time it opens**: as soon as a newer version exists, the button becomes **Update to X.Y.Z**, downloads the `PKTube-TV-<version>-arm64.apk` published on GitHub, checks the package, version and signature, then starts the Android TV installer (one confirmation with the remote). The permission to install unknown apps is asked once, and the installation resumes when returning from settings. No more transferring the file or installing it from a file manager.

**Limitations:** YouTube ad filtering is experimental and does not guarantee an ad-free experience. Without document-start script support in Android System WebView, the later fallback cannot filter initial requests; its effectiveness on the Pop remains unverified. The Cast Connect receiver and its native player are experimental. Receiving requires a Google Cast ID associated with the TV package, sender-side configuration and device registration for a sideloaded APK; it has not yet been validated. Remote navigation on websites is not guaranteed. Stream detection and phone favourites sync are not implemented yet. Playback and controls need verification on an Android TV device.

See the [changelog](CHANGELOG.md). Support the project on [Ko-fi](https://ko-fi.com/pouark).
