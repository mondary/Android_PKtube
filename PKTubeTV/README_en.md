# PKTube TV — prototype

Version **2026.12.175** · Android TV

In **Receive** mode, the phone remote also sets the **Resolution** (Auto or maximum height), shows the actual resolution and buffer ahead, and passes the **buffer**, **disk cache** and **pre-download** settings to the player. Use **Audio language** and **Subtitles** for YouTube and streaming, or **Off** to hide text. Subtitles stay on screen when zooming. Update PKTube on the phone too.

To receive YouTube or a PK Vidéocaster stream, choose **Recevoir · PKTube** on the TV. On the phone, open **Cast → PKTube TV** and enter the six digits on screen. Enter the displayed IP address if needed. Use a trusted local network only: the direct connection is not encrypted. **Back** on the TV closes the session. This mode does not require Google Cast Connect and offers picture brightness and framing from the phone.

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

**Limitations:** YouTube depends on the TV WebView, playback permissions and possible sign-in prompts. Ad filtering remains experimental. The separate Google Cast Connect mode requires a Cast ID associated with the package and device registration for a sideloaded APK. Remote navigation on websites is not guaranteed. Stream detection on the box and phone favourites sync are not implemented.

See the [changelog](CHANGELOG.md). Support the project on [Ko-fi](https://ko-fi.com/pouark).
