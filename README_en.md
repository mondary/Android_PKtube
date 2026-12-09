# <img src="icon.png" align="top" height="44"> PKTube

[Français](README.md) · [English](README_en.md)

Version **2026.12.89** · Android · arm64

PKTube is an Android app for YouTube and YouTube Music, forked from [NouTube](https://github.com/nonbili/NouTube).

## Installation

Download the `arm64` APK from the [latest PKTube release](https://github.com/mondary/Android_PKtube/releases/latest) and open it on your Android 8 or newer phone. For later updates, open **About → Check for updates** in PKTube.

See the [changelog](CHANGELOG.md) for the release history.

## Features

- Background playback and ad blocking.
- Local library and history, with no sign-in required.
- Video downloads and an RSS reader for YouTube channels.
- Live chat, original audio tracks, Shorts hiding and custom CSS.
- The floating button opens a scrollable service list and remembers its position: YouTube, Music, Vidéocaster, the chosen networks and **Settings**. The three-dot menu is gone on Android; settings merge preferences, PK options and appearance, **Extensions** there manages enable/disable/add, and the update button sits directly under "About". The dark **PK Vidéocaster** home hides page-only controls. Favourites, imported library entries and saved pages remain separate: once opened, their tiles show a local screenshot kept on the device. Long-press an image to download it or copy its address.
- Under **Settings → Navigation**, choose the floating button and its color, a service sticker dock on any edge, or swipeable service cards. Social cards show a page preview when available, kept only for the session. The menu also lets you share or copy the active web page address. Tap the small handle to open the dock, then choose a service or tap outside to close it.
- Social networks opened from the floating button stay separate from Vidéocaster tabs; a social URL opened manually in the browser remains a normal tab. Links opened from X or another site now open in a new tab in that same browser, with its controls, sharing, downloads and extensions. Back stays in Vidéocaster and returns to its home at the start of the history, with no close button: the floating button switches services, and the Vidéocaster home title bar also swipes left or right to switch. Detected streams of a page are named by server and quality, one stream per server directory. The **media pill** remains available after pausing and offers play/pause or a return to the video, even while another service is shown.
- The home page's **+** button enters an address or imports a JSON/M3U library from a link (or pasted text) without adding it to the app.
- **One mini player for the whole app**: a YouTube video keeps playing in a corner while you open another service, and a browser video keeps playing there when you return to YouTube. Play/pause and link controls let you return to the full video at its current position. PK Vidéocaster tabs are kept between sessions.
- In fullscreen, PK controls appear automatically over the site player and fold away to reveal the site's controls. They offer play/pause, speed (up to 2×), picture fit, brightness, volume and access to detected streams.
- Hold a playing video to temporarily switch to 2×; release to restore its previous speed. Works in YouTube, Vidéocaster and the stream player.
- Open a compatible direct stream in the Android player to switch sources without leaving the player, or tap the **Chromecast** icon in the stream sheet to send it to a Cast device. Use the player buttons to choose speed, **zoom** (0–100%) and quality. Double-tap on the left or right to skip back or forward 10 s. **Data saver** uses the lowest bitrate offered by the source. Swipe on the left for brightness and on the right for volume.
- **SponsorBlock** is installed the first time the browser is used to skip sponsored segments; uBlock Origin blocks ads. The add-on manager also opens from settings, in the Tools section.
- Supported sign-in fields use Android autofill. If a provider rejects the embedded browser, **Extensions → Open in system browser** lets you continue in a separate session.
- Android Auto: YouTube search and audio playback. Sign in to YouTube in PKTube to access **Watch Later**, your playlists and your YouTube history. Playlists continue to the next video even when YouTube's general autoplay is off; **Previous**, **Next**, **Like** and a single cycling speed button are available on the car screen. The sound pauses for a prompt or a call, then resumes. A video started from the car plays on the phone YouTube page while the app is still open, so its sound takes the same route.
- TV casting: on a video, open **⋮ → Cast with Web Video Caster** to hand its link to the Web Video Caster Android app.

## Screenshots

<img src="PKTube/store/screenshots/01-youtube.png" width="240" alt="Ad-free YouTube in PKTube"> <img src="PKTube/store/screenshots/02-videocaster.png" width="240" alt="PK Vidéocaster and its favourite sites"> <img src="PKTube/store/screenshots/03-mini-player.png" width="240" alt="YouTube video mini player">

The presentation page, banner and media kit live in [`PKTube/store/`](PKTube/store/index.html). The Android project and its tooling are grouped in [`PKTube/`](PKTube/).

## Ideas in progress

Card navigation draws inspiration from Tinder, Stage Manager and Time Machine; YouTube and Music previews remain to be developed. PK Vidéocaster aims for an experience inspired by [Soul Browser](https://play.google.com/store/apps/details?id=com.mycompany.app.soulbrowser) and [Web Video Caster](https://www.webvideocaster.app/). An Android TV app and receiver are under consideration; these projects have not yet shipped and compatibility with third-party receivers has not been established.

## Upstream project

NouTube is also available on [F-Droid](https://f-droid.org/packages/jp.nonbili.noutube), [TestFlight](https://testflight.apple.com/join/kkUdF2hV) and [desktop](https://github.com/nonbili/NouTube-Desktop), and as a [Firefox](https://addons.mozilla.org/addon/noutube/) or [Chrome](https://chromewebstore.google.com/detail/noutube/cpmippodfdmialcoaegbbmhpdamodoif) extension.

See the [contribution guide](CONTRIBUTING.md) and [translations on Weblate](https://hosted.weblate.org/projects/noutube).

## Support

Support PKTube on [Ko-fi](https://ko-fi.com/pouark).
