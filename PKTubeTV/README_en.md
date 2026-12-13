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

The home screen has a **Check for updates** button. It searches the project's GitHub releases for APKs named `PKTube-TV-<version>-arm64.apk`. Android asks for confirmation before installing and may request permission to install from PKTube TV. The installed version and the downloaded APK must have the same signature.

**Limitations:** YouTube ad filtering is experimental, requires document-start script support in Android System WebView and does not guarantee an ad-free experience. The Cast Connect receiver and its native player are experimental. Receiving requires a Google Cast ID associated with the TV package, sender-side configuration and device registration for a sideloaded APK; it has not yet been validated. Remote navigation on websites is not guaranteed. Stream detection and phone favourites sync are not implemented yet. Playback and controls need verification on an Android TV device.

See the [changelog](CHANGELOG.md). Support the project on [Ko-fi](https://ko-fi.com/pouark).
