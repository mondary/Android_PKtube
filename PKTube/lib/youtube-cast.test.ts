import { describe, expect, it } from 'bun:test'
import { extractYouTubeCastTarget, resolveYouTubeCastInput } from './youtube-cast'

describe('extractYouTubeCastTarget', () => {
  it('extracts watch, playlist, shorts, live and youtu.be URLs', () => {
    expect(extractYouTubeCastTarget('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&t=42s')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: 'PL123',
      startSeconds: 42,
      isLive: false,
      isShort: false,
    })
    expect(extractYouTubeCastTarget('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM123')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: 'RDAMVM123',
      startSeconds: 0,
      isLive: false,
      isShort: false,
    })
    expect(extractYouTubeCastTarget('https://m.youtube.com/shorts/abcDEF12345')).toEqual({
      videoId: 'abcDEF12345',
      listId: '',
      startSeconds: 0,
      isLive: false,
      isShort: true,
    })
    expect(extractYouTubeCastTarget('https://www.youtube.com/live/abcDEF12345?t=120')).toEqual({
      videoId: 'abcDEF12345',
      listId: '',
      startSeconds: 0,
      isLive: true,
      isShort: false,
    })
    expect(extractYouTubeCastTarget('https://youtu.be/dQw4w9WgXcQ?t=1m30s')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: '',
      startSeconds: 90,
      isLive: false,
      isShort: false,
    })
  })

  it('rejects non-video and non-YouTube URLs', () => {
    expect(extractYouTubeCastTarget('https://m.youtube.com/')).toBeNull()
    expect(extractYouTubeCastTarget('https://m.youtube.com/@channel')).toBeNull()
    expect(extractYouTubeCastTarget('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(extractYouTubeCastTarget('')).toBeNull()
  })
})

describe('resolveYouTubeCastInput', () => {
  it('uses player timestamp and title when player matches the current watch video', () => {
    expect(
      resolveYouTubeCastInput('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL42', {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        current: 95.8,
        title: 'Never Gonna Give You Up - YouTube',
      }),
    ).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: 'PL42',
      positionSec: 95,
      title: 'Never Gonna Give You Up',
    })
  })

  it('keeps the Short video id even when #movie_player still points at an earlier watch video', () => {
    expect(
      resolveYouTubeCastInput('https://m.youtube.com/shorts/SHORT_ID_11', {
        url: 'https://www.youtube.com/watch?v=OLD_VIDEO_1',
        current: 120,
        title: 'Short clip',
      }),
    ).toEqual({
      videoId: 'SHORT_ID_11',
      listId: '',
      positionSec: 0,
      title: 'Short clip',
    })
  })

  it('transfers voices and captions only for the video being sent, not a stale player behind a Short', () => {
    const audio = {
      currentId: 'fr.4', tracks: [{ id: 'fr.4', name: 'Français', original: true, autoDubbed: false }],
      captions: { currentId: '', tracks: [{ id: '.en', name: 'English', languageCode: 'en' }] },
    }
    const info = { url: 'https://www.youtube.com/watch?v=OLD_VIDEO_1', audio }
    expect(resolveYouTubeCastInput(info.url, info)?.audio).toEqual(audio)
    expect(resolveYouTubeCastInput('https://m.youtube.com/shorts/SHORT_ID_11', info)?.audio).toBeUndefined()
  })

  it('always starts live streams at 0', () => {
    expect(
      resolveYouTubeCastInput('https://m.youtube.com/live/LIVE_ID_123', {
        url: 'https://www.youtube.com/watch?v=LIVE_ID_123',
        current: 4500,
        title: 'Live stream',
      }),
    ).toEqual({
      videoId: 'LIVE_ID_123',
      listId: '',
      positionSec: 0,
      title: 'Live stream',
    })
  })
})
