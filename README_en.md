# <img src="icon.png" align="top" height="44"> PKTube

[Français](README.md) · [English](README_en.md)

**All of YouTube. Every screen. One player.**

Version **2026.12.181** · Android 8+ · arm64 APK

PKTube brings together in a single Android app:

- **Ad-free YouTube**: background playback, downloads, a local library and history, with no account required.
- **PK Vidéocaster**: a Gecko browser with uBlock Origin and SponsorBlock, a streaming home with favourite tiles, kept tabs, Cast and DLNA.
- **A universal player** for HLS, DASH and direct streams: speed, quality, framing, disk cache, pre-download and configurable gestures.
- **One mini player** that follows playback from one app to the next, all the way to Android Auto and your TV remote.

## Installation and updates

Download the `arm64` APK from the [latest PKTube release](https://github.com/mondary/Android_PKtube/releases/latest) and open it on an Android 8 or newer phone. The APK is signed with a stable certificate: later versions install over it without uninstalling the app.

For later updates, open **Settings → Check for updates**, at the top of the screen. The **Stable** channel only receives validated releases; **Dev** receives test builds as pre-releases.

See the [changelog](CHANGELOG.md) for the release history.

## YouTube

- Background playback and ad blocking.
- **YouTube player**: the fullscreen button forces landscape; exiting returns to the list in portrait. To switch by turning your phone, leave **Settings → YouTube → Playback & display → Automatic fullscreen in landscape** and Android auto-rotate on.
- Local library and history, with no sign-in required.
- Video downloads and an RSS reader for YouTube channels.
- Live chat, original audio tracks, Shorts hiding and custom CSS.
- External links in YouTube descriptions and comments open with Android’s app chooser.
- In fullscreen, **Audio** sets the volume and voice, **CC** sets subtitles.
- Share a video at the current position: the share sheet adds a timestamped link (for example 12:34) that reopens YouTube at that exact moment, next to the normal link.

## PK Vidéocaster

- **Browser**: PK Vidéocaster uses Gecko (Firefox). uBlock Origin blocks ads and **SponsorBlock** is installed the first time the browser is used to skip sponsored segments. The add-on manager opens from settings, in the Tools section.
- The floating button opens services as an arc around it or as a dock along the edge, chosen in **Settings → Interface**, and remembers its position: YouTube, Music, Vidéocaster, the networks enabled in **Settings → Network → Social networks** and **Settings**. The three-dot menu is gone on Android; settings merge preferences, PK options and appearance, **Extensions** there manages enable/disable/add, and the update button sits directly under "About".
- The dark **PK Vidéocaster** home hides page-only controls. Favourites, imported library entries and saved pages remain separate: once opened, their tiles show a local screenshot kept on the device. Long-press an image to download it or copy its address.
- Social networks opened from the floating button stay separate from Vidéocaster tabs; a social URL opened manually in the browser remains a normal tab. Back stays in Vidéocaster and returns to its home at the start of the history, with no close button: the floating button switches services, and the Vidéocaster home title bar also swipes left or right to switch.
- Detected streams of a page are named by server and quality, one stream per server directory. A **permanent bubble** reports any video or audio playing in a tab, even in the background: it names the source, offers a stop button and opens the playing tab.
- The home page's **+** button enters an address or imports a JSON/M3U library from a link (or pasted text) without adding it to the app.
- **Now playing in the browser**: when media is out of view, a bar at the bottom shows its title, its artwork when the page provides one, and its progress. Pause or resume without leaving the page. Tap the title to return to the media, or the cross to stop it.
- In fullscreen on a site, PK controls appear automatically over the site player and fold away to reveal the site's controls: play/pause, speed (up to 2×), framing, brightness, volume and detected streams.
- Supported sign-in fields use Android autofill. If a provider rejects the embedded browser, **Extensions → Open in system browser** lets you continue in a separate session.
- In the detected streams list, **Share** passes the stream address to Android for copying or sending. Some links expire or require a session.
- Download streams: a **Download** button in the stream sheet and in the player, next to the two picture-in-picture buttons, saves direct streams. The video is buffered whole with the player's cookies, referer and user agent, then appears in Downloads once complete; a site that refuses the extractor can therefore be saved as soon as its video plays. Android notifications show progress and the result when allowed. HLS/DASH playlists still go through yt-dlp.
- The Vidéocaster home offers to **resume a film** where it stopped and lists the **recent streams**; the stream sheet finds the ones already seen on a page after a reload. If the Android player fails, PKTube attempts to resume in the site player; some sites require manual interaction.

## Players and gestures

- **Android stream player**: open a compatible direct stream to switch sources without leaving the player, or tap the **Chromecast** icon in the stream sheet to send it to the Cast device of your choice. Use the player buttons to choose speed, **zoom** (0–100%) and quality. Double-tap on the left or right to skip back or forward 10 s. **Data saver** uses the lowest bitrate offered by the source.
- The player keeps several minutes ahead (configurable up to 30 min), can keep downloaded data on disk and pre-downloads the rest of a started video. The progress bar shows the sections already loaded.
- **One mini player shared by YouTube and browser videos**: a YouTube video keeps playing in a corner while you open another service, and a browser video keeps playing there when you return to YouTube. One at a time: the other pauses. Tap the mini player to expand it, tap its cross to close it. PK Vidéocaster tabs are kept between sessions.
- **Two picture-in-pictures** for the stream player: the **mini player** shrinks it into a corner of the app, so Vidéocaster can keep being browsed while it plays (tap the video for play/pause, expand or close), while the system icon leaves it above the other apps, home screen included. In fullscreen on a site, the **Exit full screen** button returns to the page.
- **Hold for 2×**: hold a finger on a playing video to temporarily switch to 2×; release to restore the previous speed. Works in YouTube, Vidéocaster and the stream player.
- **Pinch**: pinch the picture with two fingers to go from the whole picture to a screen filled edge to edge. Pinching only changes the framing: it cancels the 2× hold as soon as it begins, even when the two fingers do not land at the same time. A still finger is required for 2×.
- **Speed by swiping**: drag in the middle of the player to the right to speed up or to the left to slow down. The speed follows your finger to the nearest hundredth, from 1× to 2×; the player buttons keep the 1×, 1.25×, 1.5×, 1.75× and 2× steps.
- Swipe on either side for brightness and volume: the zones (side, width, or none) are set in **Settings → PK options** with a player preview.
- The gestures are set once for YouTube and the stream player alike: width and action of each zone, sensitivity from **÷4 to ×4** and gauges as a **centre square**, **side gauges** or **at the top**.
- The streaming player also offers the **Audio** and **CC** menus in its top toolbar.
- In **Settings → PK options**, choose between a cycling speed button and all speeds, and show or hide resolution and zoom in the stream player.

## Cast, DLNA and TV remote

- **YouTube → Cast**: on the same network, choose a Cast receiver or a YouTube TV supporting DIAL. If a box, Freebox or Fire Stick is missing, open **YouTube → Settings → Link with TV code** on that screen and enter the code in PKTube. On Mac, launch the Cast receiver and try **Cast IP address** if needed. YouTube requires a receiver that also supports the YouTube player.
- **PK Vidéocaster → Streams → Cast**: direct playback on compatible Cast or DLNA receivers without Google Play Services. For **Web Video Caster Receiver**, install Web Video Caster on your phone too. That app selects and controls the receiver in this mode; it does not receive PKTube cookies.
- **PKTube TV**: for direct player control, open **Recevoir · PKTube** in [PKTube TV](https://github.com/mondary/Android_PKtube/releases/tag/tv-v2026.12.175) on your box. On the phone, choose **Cast → PKTube TV** and enter the six digits on the TV. If needed, enter the displayed IP address too. Only use a trusted local network. For YouTube and PK Vidéocaster: player volume, speed, resolution, picture brightness, fit, fill, 100% width, 100% height and fine zoom without stretching. Standard receivers only offer the controls the TV exposes.
- The Cast remote opens after connecting. Minimize it with the down arrow or Back, then tap the TV bubble to return. Drag the bubble to move it; it keeps its position. For YouTube and PK Vidéocaster, the remote offers 10-second skips, a timeline and the playback speeds the stream and receiver allow. Hold the playback button for temporary 2× on supported devices. Source selection remains available in PK Vidéocaster.
- In the remote, **Audio language** and **Subtitles** are set separately for YouTube and streaming. Choose **Off** to hide subtitles. Only available tracks are offered. For YouTube, **Cast → Prefer French audio** requests French when available, including automatic dubs. Disable this option to follow the phone's voice. If the TV output is fixed, the remote tries the player volume.
- In the remote, **Resolution** caps the video bandwidth for YouTube or the stream (Auto or maximum height) and shows the actual resolution being decoded plus buffer ahead. The **Buffer ahead**, **Stream disk cache** and **Stream pre-download** settings apply to PKTube TV reception: the player keeps ahead buffered, reuses the disk cache and downloads the rest after the configured watch time. Other receivers manage their own quality and buffer.
- The remote has its own **black background by default**, even if the app is light. Tap the sun to switch to white or use **Settings → Interface → Theme → Light Cast remote**.

## Android Auto

- YouTube search and audio playback. Sign in to YouTube in PKTube to access **Watch Later**, your playlists and your YouTube history. Playlists continue to the next video even when YouTube's general autoplay is off; **Previous**, **Next**, **Like** and a single cycling speed button are available on the car screen. The sound pauses for a prompt or a call, then resumes. A video started from the car plays on the phone YouTube page while the app is still open, so its sound takes the same route.

## Appearance and settings

- The app opens in dark theme, which saves battery on OLED screens. The system theme or the light theme is chosen in **Settings → Interface → Theme**.

## Screenshots

<img src="PKTube/store/screenshots/01-youtube.png" width="240" alt="Big Buck Bunny playing in YouTube on PKTube"> <img src="PKTube/store/screenshots/02-videocaster.png" width="240" alt="PK Vidéocaster plays a detected stream in the page"> <img src="PKTube/store/screenshots/03-now-playing.png" width="240" alt="Now playing bar at the bottom of the screen">
<img src="PKTube/store/screenshots/04-cast-remote.png" width="240" alt="Dark Cast remote: volume, languages, subtitles and resolution"> <img src="PKTube/store/screenshots/05-player-gestures.png" width="240" alt="Speed gesture readout in the Android player"> <img src="PKTube/store/screenshots/06-pktube-tv.png" width="240" alt="PKTube TV home screen">

Left to right, top to bottom: ad-free YouTube, a stream played in PK Vidéocaster, the now playing bar, the dark Cast remote on PKTube TV, the Android player’s speed gesture and the PKTube TV home screen.

The presentation page, banner and media kit live in [`PKTube/store/`](PKTube/store/index.html). See the [changelog](CHANGELOG.md) for the release history.

## Licence

PKTube is distributed under the free software [GNU AGPL v3](LICENSE) licence.

## Support

Support PKTube on [Ko-fi](https://ko-fi.com/pouark).
