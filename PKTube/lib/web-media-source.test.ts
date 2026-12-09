import { describe, expect, it } from 'bun:test'
import { pickWebMediaSource, type WebMediaState } from './web-media-source'

const media = (playing: boolean, extra: Partial<WebMediaState> = {}): WebMediaState => ({
  tab: '1',
  playing,
  muted: false,
  startedAt: 10,
  ...extra,
})

describe('pickWebMediaSource', () => {
  it('keeps a started video while it is paused, so it can be resumed', () => {
    expect(pickWebMediaSource({ a: media(false) })).toMatchObject({ key: 'a', playing: false })
  })

  it('ignores a video that never played or that ended', () => {
    expect(pickWebMediaSource({ a: media(false, { startedAt: 0 }) })).toBeNull()
    expect(pickWebMediaSource({ a: media(false, { ended: true }) })).toBeNull()
    expect(pickWebMediaSource({})).toBeNull()
  })

  it('gives what plays over what waits', () => {
    expect(pickWebMediaSource({ a: media(false, { startedAt: 99 }), b: media(true, { startedAt: 1 }) })?.key).toBe('b')
  })

  it('gives sound over silence, then the most recent start', () => {
    expect(pickWebMediaSource({ a: media(true, { muted: true, startedAt: 99 }), b: media(true) })?.key).toBe('b')
    expect(pickWebMediaSource({ a: media(true, { startedAt: 1 }), b: media(true, { startedAt: 2 }) })?.key).toBe('b')
  })

  it('lists only what plays when asked, the chosen tab first', () => {
    const all = { a: media(false, { startedAt: 99 }), b: media(true, { tab: '2', startedAt: 5 }), c: media(true, { startedAt: 1 }) }
    expect(pickWebMediaSource(all, { playingOnly: true })).toMatchObject({ key: 'b' })
    expect(pickWebMediaSource(all, { playingOnly: true, preferTab: '1' })).toMatchObject({ key: 'c' })
    expect(pickWebMediaSource({ a: media(false) }, { playingOnly: true })).toBeNull()
  })
})
