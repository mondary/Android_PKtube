import { describe, expect, it } from 'bun:test'
import { toYouTubeWatchUrl } from './youtube-watch-url'

describe('toYouTubeWatchUrl', () => {
  it('turns an embed into the page the app can play', () => {
    expect(toYouTubeWatchUrl('https://www.youtube.com/embed/aqz-KE-bpKQ?autoplay=1')).toBe(
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
    )
    expect(toYouTubeWatchUrl('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ')).toBe(
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
    )
    expect(toYouTubeWatchUrl('https://youtu.be/aqz-KE-bpKQ?t=10')).toBe(
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
    )
  })

  it('leaves a playable page and other sites alone', () => {
    expect(toYouTubeWatchUrl('https://m.youtube.com/watch?v=aqz-KE-bpKQ')).toBe(
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
    )
    expect(toYouTubeWatchUrl('https://m.youtube.com/shorts/F2813r_VyTI')).toBe(
      'https://m.youtube.com/shorts/F2813r_VyTI',
    )
    expect(toYouTubeWatchUrl('https://example.test/video.mp4')).toBe('https://example.test/video.mp4')
  })
})
