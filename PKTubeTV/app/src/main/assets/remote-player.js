// Installed only on YouTube. Keep the real watch player in its own DOM so
// YouTube still handles media, account prompts, playlists and navigation.
(() => {
  if (window !== window.top || window.__pkRemote) return

  const css = document.createElement('style')
  css.textContent = `
    [data-pk-host]:not([data-pk-frame]) {
      position:relative!important;
      transform:none!important; perspective:none!important; filter:none!important;
      contain:none!important; will-change:auto!important; overflow:visible!important;
      clip-path:none!important; z-index:2147483646!important;
    }
    [data-pk-frame] {
      position:fixed!important; left:0!important; top:0!important; margin:0!important;
      padding:0!important; width:100vw!important; height:100vh!important;
      max-width:none!important; max-height:none!important; background:black!important;
      overflow:hidden!important; border:0!important; z-index:2147483647!important;
    }
    [data-pk-frame] > video[data-pk-video] {
      position:absolute!important; left:0!important; top:0!important; margin:0!important;
      width:100%!important; height:100%!important; max-width:none!important; max-height:none!important;
      object-fit:contain!important; object-position:center!important; transform-origin:center!important;
      transform:scale(var(--pk-scale))!important; z-index:1!important;
    }`

  let settings, current, currentId, presented, frame
  let started = false
  let audioReload
  let playBlocked = false
  let failedSince = 0
  let qualityPlayer, qualityVideo, qualityVideoId
  let qualityApplied = 0
  let qualityDone = false
  const hosts = []

  function restore() {
    if (!presented) return
    window.__pkPresentCaptions?.(presented, null)
    presented.removeAttribute('data-pk-video')
    frame.removeAttribute('data-pk-frame')
    frame.style.removeProperty('--pk-scale')
    if (frame.hasAttribute('data-pk-top')) {
      frame.removeAttribute('popover')
      frame.removeAttribute('data-pk-top')
    }
    for (const host of hosts) host.removeAttribute('data-pk-host')
    hosts.length = 0
    presented = frame = null
  }

  function present(player, video) {
    if (presented !== video || frame !== video.parentElement) {
      restore()
      if (!css.isConnected) document.documentElement.appendChild(css)
      presented = video
      frame = video.parentElement
      frame.setAttribute('data-pk-frame', '')
      video.setAttribute('data-pk-video', '')
      // Keep the video in its original DOM, above the masthead and related
      // videos even when YouTube creates new stacking contexts on pause.
      if (frame.showPopover && !frame.hasAttribute('popover')) {
        frame.setAttribute('popover', 'manual')
        frame.setAttribute('data-pk-top', '')
      } else {
        for (let host = frame.parentElement; host && host !== document.body; host = host.parentElement) {
          hosts.push(host)
          host.setAttribute('data-pk-host', '')
        }
      }
    }
    // YouTube moves the same player between hosts after initial load. Moving
    // an open popover closes it without changing the video's parent.
    if (frame.isConnected && frame.hasAttribute('data-pk-top') && !frame.matches(':popover-open')) {
      frame.showPopover()
    }
    // The video fills the viewport with object-fit:contain, so the CSS scale
    // is relative to fit, not to the pixel size of the source.
    const x = innerWidth / video.videoWidth
    const y = innerHeight / video.videoHeight
    const fit = Math.min(x, y)
    const zoom = settings.zoom
    const scale = zoom === -1 ? x : zoom === -2 ? y : fit + (Math.max(x, y) - fit) * zoom / 100
    frame.style.setProperty('--pk-scale', String(scale / fit))
    window.__pkPresentCaptions?.(player, frame)
  }

  function visible(selector) {
    for (const node of document.querySelectorAll(selector)) {
      if (node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden') return true
    }
    return false
  }

  function navigate(player, previous) {
    const method = previous ? 'previousVideo' : 'nextVideo'
    if (typeof player[method] !== 'function') return false
    const button = player.querySelector(previous ? '.ytp-prev-button' : '.ytp-next-button')
    if (button && (button.disabled || button.getAttribute('aria-disabled') === 'true')) return false
    // Otherwise YouTube may interpret Previous as restarting this video.
    if (previous) player.seekTo?.(0)
    player[method]()
    return true
  }

  const QUALITY_HEIGHTS = {
    tiny: 144, small: 240, medium: 360, large: 480,
    hd720: 720, hd1080: 1080, hd1440: 1440,
    hd2160: 2160, hd2880: 2880, highres: 4320,
  }

  function qualityHeight(name) {
    if (typeof name !== 'string') return 0
    const key = name.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(QUALITY_HEIGHTS, key)) return QUALITY_HEIGHTS[key]
    const match = /^hd(\d+)$/.exec(key)
    if (!match) return 0
    const height = Number(match[1])
    return Number.isSafeInteger(height) && height > 0 ? height : 0
  }

  function qualityCap(value) {
    if (typeof value === 'number') return value
    if (typeof value === 'string' && value.trim() !== '') return Number(value)
    return NaN
  }

  function offeredQualities(player, ad) {
    if (ad || !player || typeof player.getAvailableQualityLevels !== 'function') return []
    const raw = player.getAvailableQualityLevels()
    if (!Array.isArray(raw)) return []
    const levels = []
    const seen = new Set()
    for (const name of raw) {
      if (typeof name !== 'string' || name.toLowerCase() === 'auto') continue
      const height = qualityHeight(name)
      if (!height || seen.has(height)) continue
      seen.add(height)
      levels.push({ name, height })
    }
    levels.sort((a, b) => a.height - b.height)
    return levels
  }

  function applyQuality(player, levels, cap) {
    const target = cap === 0 ? null : levels.find(level => level.height === cap)
    if (cap !== 0 && !target) return false
    if (typeof player.setPlaybackQualityRange === 'function') {
      const result = cap === 0
        ? player.setPlaybackQualityRange('auto', 'auto')
        : player.setPlaybackQualityRange(levels[0].name, target.name)
      return result !== false
    }
    if (typeof player.setPlaybackQuality === 'function') {
      return player.setPlaybackQuality(cap === 0 ? 'auto' : target.name) !== false
    }
    return false
  }

  function playbackHeight(player, video) {
    if (player && typeof player.getPlaybackQuality === 'function') {
      const height = qualityHeight(player.getPlaybackQuality())
      if (height) return height
    }
    const width = Number(video?.videoWidth) || 0
    const height = Number(video?.videoHeight) || 0
    if (width > 0 && height > 0) return Math.round(Math.min(width, height))
    return height > 0 ? Math.round(height) : 0
  }

  function bufferAheadMs(video) {
    const ranges = video?.buffered
    if (!ranges || !ranges.length) return 0
    const time = Number(video.currentTime)
    if (!Number.isFinite(time)) return 0
    for (let i = 0; i < ranges.length; i++) {
      const start = Number(ranges.start(i))
      let end = Number(ranges.end(i))
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      if (start > time + 1e-3 || end < time) continue
      for (let j = i + 1; j < ranges.length; j++) {
        const nextStart = Number(ranges.start(j))
        const nextEnd = Number(ranges.end(j))
        if (!Number.isFinite(nextStart) || !Number.isFinite(nextEnd) || nextStart > end + 0.25) break
        if (nextEnd > end) end = nextEnd
      }
      return Math.max(0, Math.round((end - time) * 1000))
    }
    return 0
  }

  function sync(action, value) {
    if (!settings) return
    const player = document.getElementById('movie_player')
    const video = player?.querySelector('video.html5-main-video') || player?.querySelector('video')
    const ad = player?.matches('.ad-showing, .ad-interrupting')
    const status = player?.getPlayerResponse?.()?.playabilityStatus?.status
    // Login, consent and content checks need the page and the TV's D-pad.
    // They are not fatal stream failures.
    const prompt = status === 'LOGIN_REQUIRED' || status === 'AGE_CHECK_REQUIRED' ||
      status === 'CONTENT_CHECK_REQUIRED' || status === 'LIVE_STREAM_OFFLINE' ||
      visible('tp-yt-paper-dialog:not([aria-hidden="true"]), [role="dialog"][aria-modal="true"], ytd-consent-bump-v2-lightbox, ytm-consent-bump-renderer')
    // YouTube briefly swaps players and error containers around ads and input.
    // Keep a playing video alive; a real failure must persist before the phone drops the cast.
    const bad = !ad && !prompt && (status === 'UNPLAYABLE' || status === 'ERROR' ||
      !!video?.error || visible('.ytp-error .ytp-error-content-wrap, ytd-playability-error-supported-renderers'))
    const now = performance.now()
    if (!bad) failedSince = 0
    else if (!failedSince) failedSince = now
    const active = !!video && !video.paused && !video.ended && video.readyState >= 2 && !video.error
    const failed = bad && (!!video?.error || (!active && now - failedSince > 2000))
    const ready = !prompt && !failed && location.pathname === '/watch' && !ad && video && video.readyState >= 1
    const info = !ad && player?.getVideoData?.()
    const videoId = info?.video_id || new URLSearchParams(location.search).get('v')
    const qualityMatches = qualityDone && qualityPlayer === player &&
      qualityVideo === video && qualityVideoId === videoId
    const selecting = action === 'audio' || action === 'subtitles'
    let ok = !selecting || (ready && videoId === settings.id)
    let audio, subtitles
    if (audioReload && (failed || videoId !== audioReload.id || (ready && video.duration > 0))) audioReload = undefined
    if (ready) {
      // Apply the phone position before selecting a voice: changing audio
      // can synchronously empty the video and reset its duration and volume.
      const initial = !started && videoId === settings.id
      if (initial) {
        if (settings.start > 0 && Number.isFinite(video.duration)) {
          video.currentTime = Math.min(video.duration, settings.start / 1000)
        }
        started = true
      }
      if (ok && action) {
        const captions = window.__pkCastCaptions?.(player, action === 'subtitles' ? settings.trackId : undefined)
        if (!captions && action === 'subtitles') ok = false
        if (captions) subtitles = {
          currentId: captions.currentId,
          tracks: captions.tracks.map(({ id, name }) => ({ id, name })),
        }
      }
      const track = action === 'audio' ? settings.trackId : initial ? settings.initialAudio : null
      if (ok && (action || track)) audio = window.__pkCastAudio?.(player)
      if (ok && track && track !== audio?.currentId) {
        const previous = { id: videoId, position: video.currentTime, duration: video.duration }
        const selected = window.__pkCastAudio?.(player, track)
        if (selected) {
          audio = selected
          if (!(video.duration > 0) && previous.duration > 0) audioReload = previous
        } else if (action === 'audio') ok = false
      }
    }
    if (video) {
      if (action === 'volume' || action === 'mute') {
        // Synchronize YouTube's own mixer too: it reapplies its saved volume
        // after audio-track changes, ads and playlist transitions.
        if (action === 'volume') player.setVolume?.(Math.round(settings.volume * 100))
        if (settings.muted) player.mute?.()
        else player.unMute?.()
      }
      if (video.volume !== settings.volume) video.volume = settings.volume
      if (video.muted !== settings.muted) video.muted = settings.muted
    }
    if (ready && !audioReload) {
      if (Math.abs(video.playbackRate - settings.rate) > 0.001) video.playbackRate = settings.rate
      const first = video !== current || currentId !== videoId
      current = video
      currentId = videoId
      if (action === 'next' || action === 'previous') ok = navigate(player, action === 'previous')
      if (action === 'seek' || action === 'skip') {
        const ranges = video.seekable
        if (!ranges.length) ok = false
        else {
          const to = value / 1000 + (action === 'skip' ? video.currentTime : 0)
          video.currentTime = Math.max(ranges.start(0), Math.min(to, ranges.end(ranges.length - 1)))
        }
      }
      if (action === 'toggle') settings.autoplay = video.paused || video.ended
      if (first || action === 'toggle' || action === 'play' || action === 'pause') {
        if (!settings.autoplay) video.pause()
        else if (video.paused || video.ended) {
          playBlocked = false
          video.play().catch(error => {
            if (video === current && error.name === 'NotAllowedError') {
              playBlocked = true
              restore()
            }
          })
          if (!first && video.paused) ok = false
        }
      }
    } else if (['next', 'previous', 'seek', 'skip', 'toggle'].includes(action)) ok = false

    let levels
    let qualityOk = true
    if (action === 'quality') {
      levels = offeredQualities(player, ad)
      const cap = qualityCap(value)
      const valid = Number.isInteger(cap) && (cap === 0 || levels.some(level => level.height === cap))
      if (!player || !valid) qualityOk = false
      else if (applyQuality(player, levels, cap)) {
        qualityPlayer = player
        qualityVideo = video
        qualityVideoId = videoId
        qualityApplied = cap
        qualityDone = true
      } else qualityOk = false
    } else if (!ad && ready && !audioReload && player && video && !qualityMatches) {
      levels = offeredQualities(player, ad)
      const desired = qualityCap(settings.quality)
      // A listed cap waits for YouTube to publish its levels instead of
      // falling back to Auto when the first ready frame arrives too early.
      const known = desired === 0 || (levels.length > 0 && Number.isInteger(desired))
      if (known) {
        const offered = desired === 0 || levels.some(level => level.height === desired)
        const cap = offered ? desired : 0
        const applied = applyQuality(player, levels, cap)
        qualityPlayer = player
        qualityVideo = video
        qualityVideoId = videoId
        qualityApplied = applied ? cap : 0
        qualityDone = true
      }
    }

    if (ready && !video.paused) playBlocked = false
    if (!audioReload || prompt || playBlocked) {
      if (!ready || playBlocked || !video.videoWidth || !video.videoHeight || !innerWidth || !innerHeight) restore()
      else present(player, video)
    }
    if (!action) return
    if (!levels) levels = offeredQualities(player, ad)
    const videoQuality = qualityDone && qualityPlayer === player &&
      qualityVideo === video && qualityVideoId === videoId ? qualityApplied : 0
    const buffering = !failed && (!!audioReload || !ready || video.seeking || (!video.paused && video.readyState < 3))
    const wider = video && video.videoWidth * innerHeight > video.videoHeight * innerWidth
    const zoomProgress = settings.zoom >= 0 ? settings.zoom : (settings.zoom === -2) === wider ? 100 : 0
    return {
      ok: ok && qualityOk && (!failed || action === 'status'), started, failed, buffering, zoomProgress,
      volume: video?.volume ?? settings.volume, muted: video?.muted ?? settings.muted,
      rate: ready && !audioReload ? video.playbackRate : settings.rate, autoplay: settings.autoplay,
      presented: !!presented, videoId, title: info?.title || '', audio, subtitles,
      playing: !!ready && !buffering && !video.paused && !video.ended,
      position: audioReload ? Math.round(audioReload.position * 1000) : ready ? Math.round(video.currentTime * 1000) : settings.start,
      duration: Math.round((audioReload?.duration || (ready && Number.isFinite(video.duration) && video.duration) || 0) * 1000),
      seekable: !audioReload && !!ready && video.seekable.length > 0, ended: !audioReload && !!ready && video.ended,
      videoQualities: levels.map(level => level.height), videoQuality,
      videoHeight: playbackHeight(player, video), bufferAheadMs: bufferAheadMs(video),
    }
  }

  window.__pkRemote = config => {
    settings = config
    return sync(config.action, config.value)
  }
  const refresh = () => sync()
  for (const event of ['loadedmetadata', 'resize', 'playing', 'emptied', 'error']) {
    document.addEventListener(event, e => { if (e.target instanceof HTMLVideoElement) refresh() }, true)
  }
  window.addEventListener('resize', refresh)
  // Dialogs, ad transitions and SPA replacements need not produce media events.
  setInterval(refresh, 750)
})()
