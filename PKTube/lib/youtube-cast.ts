import { getTimecode } from './share-link'
import type { PlayerAudio } from '../content/cast-audio'

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/
const PATH_VIDEO_RE = /^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{6,20})(?:\/|$)/

export type YouTubeCastTarget = {
  videoId: string
  listId: string
  startSeconds: number
  isLive: boolean
  isShort: boolean
}

export type YouTubePlayerCastInfo = {
  url?: string
  current?: number
  title?: string
  audio?: PlayerAudio
}

/** Extracts the video id, optional playlist id and start time from any YouTube video URL. */
export function extractYouTubeCastTarget(rawUrl: string): YouTubeCastTarget | null {
  if (!rawUrl) return null
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  let videoId = ''
  let isLive = false
  let isShort = false
  if (host === 'youtu.be') {
    const candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? ''
    if (VIDEO_ID_RE.test(candidate)) videoId = candidate
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const queryId = parsed.searchParams.get('v') ?? ''
    if (VIDEO_ID_RE.test(queryId)) {
      videoId = queryId
    } else {
      const pathMatch = PATH_VIDEO_RE.exec(parsed.pathname)
      if (pathMatch) {
        videoId = pathMatch[1]
        isShort = parsed.pathname.startsWith('/shorts/')
        isLive = parsed.pathname.startsWith('/live/')
      }
    }
  } else {
    return null
  }
  if (!videoId) return null
  const listId = (parsed.searchParams.get('list') ?? '').trim()
  const startSeconds = isLive ? 0 : getTimecode(rawUrl)
  return { videoId, listId, startSeconds, isLive, isShort }
}

/**
 * Resolves the exact video, playlist, timestamp and title to cast from the
 * active page URL plus whatever `window.NouTube.getShareInfo()` reported.
 */
export function resolveYouTubeCastInput(
  pageUrl: string,
  playerInfo?: YouTubePlayerCastInfo | null,
): { videoId: string; listId: string; positionSec: number; title: string; audio?: PlayerAudio } | null {
  const pageTarget = extractYouTubeCastTarget(pageUrl)
  const playerTarget = playerInfo?.url ? extractYouTubeCastTarget(playerInfo.url) : null

  // Shorts and live pages identify the video in their own path, whereas
  // `#movie_player` may still report a previous watch video.
  const chosen = pageTarget?.isShort || pageTarget?.isLive
    ? pageTarget
    : (playerTarget ?? pageTarget)
  if (!chosen) return null

  const samePlayerVideo = playerTarget?.videoId === chosen.videoId
  const reportedSeconds = Number(playerInfo?.current)
  const positionSec = chosen.isLive
    ? 0
    : samePlayerVideo && Number.isFinite(reportedSeconds) && reportedSeconds > 0
      ? Math.floor(reportedSeconds)
      : chosen.startSeconds

  const listId = pageTarget?.videoId === chosen.videoId && pageTarget.listId
    ? pageTarget.listId
    : chosen.listId

  const title = typeof playerInfo?.title === 'string'
    ? playerInfo.title.replace(/ - YouTube( Music)?$/, '').trim()
    : ''

  return { videoId: chosen.videoId, listId, positionSec, title,
    ...(samePlayerVideo && playerInfo?.audio ? { audio: playerInfo.audio } : {}) }
}
