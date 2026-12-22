import { describe, expect, it } from 'bun:test'
import { cleanMediaTitle, mediaMeta, pictureOnScreen, startedSounding, type Sounding } from './now-playing'

const muted = (tab: string, startedAt = 1): Sounding => ({ tab, playing: true, muted: true, startedAt })
const loud = (tab: string, startedAt = 1): Sounding => ({ tab, playing: true, muted: false, startedAt })
const silent = (tab: string): Sounding => ({ tab, playing: false, muted: false, startedAt: 1 })

describe('the media the now playing bar follows', () => {
  it('ignores a muted video a feed autoplays', () => {
    expect(startedSounding({}, { reel: muted('1') })).toBeNull()
  })

  it('follows a video that starts with sound', () => {
    expect(startedSounding({}, { film: loud('2', 50) })).toEqual({ tab: '2', id: 'film' })
  })

  it('follows a video the user unmutes', () => {
    expect(startedSounding({ film: muted('1', 5) }, { film: loud('1', 5) })).toEqual({ tab: '1', id: 'film' })
  })

  it('does not follow a video again while it merely goes on playing', () => {
    expect(startedSounding({ film: loud('1') }, { film: loud('1') })).toBeNull()
  })

  it('follows it again once it resumes after a pause', () => {
    expect(startedSounding({ film: silent('1') }, { film: loud('1', 30) })).toEqual({ tab: '1', id: 'film' })
  })

  it('takes the latest of two pages that start together', () => {
    expect(startedSounding({}, { newest: loud('2', 20), earlier: loud('1', 10), reel: muted('3', 30) }))
      .toEqual({ tab: '2', id: 'newest' })
  })
})

describe('what a page says about its media', () => {
  it('reads a title, an artist and its artwork', () => {
    expect(mediaMeta({ title: ' Big Buck Bunny ', artist: 'Blender', art: ['https://img.test/a.jpg', 'blob:https://x', 3] }))
      .toEqual({ title: 'Big Buck Bunny', artist: 'Blender', art: ['https://img.test/a.jpg'] })
  })

  it('strips the site a title still carries', () => {
    expect(cleanMediaTitle('Never Gonna Give You Up - YouTube')).toBe('Never Gonna Give You Up')
    expect(cleanMediaTitle('Blinding Lights - YouTube Music')).toBe('Blinding Lights')
    expect(cleanMediaTitle('A - B')).toBe('A - B')
  })

  it('says nothing when it has nothing to show', () => {
    expect(mediaMeta({ title: '  ', art: [] })).toBeUndefined()
    expect(mediaMeta(null)).toBeUndefined()
    expect(mediaMeta('title')).toBeUndefined()
  })
})

describe('whether the followed picture is on screen', () => {
  it('is on screen from half the picture in the page itself', () => {
    expect(pictureOnScreen({ top: true, shown: 1 })).toBe(true)
    expect(pictureOnScreen({ top: true, shown: 0.5 })).toBe(true)
    expect(pictureOnScreen({ top: true, shown: 0.49 })).toBe(false)
  })

  it('is never known to be on screen inside another frame', () => {
    expect(pictureOnScreen({ top: false, shown: 1 })).toBe(false)
    expect(pictureOnScreen(undefined)).toBe(false)
  })
})
