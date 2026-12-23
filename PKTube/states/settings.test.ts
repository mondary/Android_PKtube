import { describe, expect, it } from 'bun:test'
import { getSettingsSnapshot, normalizeSettings, type SettingsSnapshot } from './settings'

const normalizePartialSettings = () => normalizeSettings<Partial<SettingsSnapshot>>({})

describe('settings', () => {
  it('defaults landscape forcing off and accepts only boolean preferences', () => {
    expect(getSettingsSnapshot({}).forceLandscape).toBe(false)
    expect(normalizePartialSettings()?.forceLandscape).toBe(false)
    for (const forceLandscape of [true, false]) {
      expect(getSettingsSnapshot({ forceLandscape }).forceLandscape).toBe(forceLandscape)
      expect(normalizeSettings({ forceLandscape }).forceLandscape).toBe(forceLandscape)
    }
    for (const forceLandscape of ['true', 'false', 1, null]) {
      const data = { forceLandscape } as unknown as Partial<SettingsSnapshot>
      expect(getSettingsSnapshot(data).forceLandscape).toBe(false)
      expect(normalizeSettings(data)?.forceLandscape).toBe(false)
    }
  })

  it('keeps proxy credentials out of backup and sync snapshots', () => {
    const snapshot = getSettingsSnapshot({ proxyUsername: 'device user', proxyPassword: 'device password' })
    expect(snapshot).not.toHaveProperty('proxyUsername')
    expect(snapshot).not.toHaveProperty('proxyPassword')
  })

  it('defaults disable autoplay off in snapshots and persisted settings', () => {
    expect(getSettingsSnapshot({}).disableAutoplay).toBe(false)
    expect(normalizePartialSettings()?.disableAutoplay).toBe(false)
  })

  it('preserves boolean disable autoplay preferences and rejects invalid values', () => {
    for (const disableAutoplay of [true, false]) {
      expect(getSettingsSnapshot({ disableAutoplay }).disableAutoplay).toBe(disableAutoplay)
      expect(normalizeSettings({ disableAutoplay }).disableAutoplay).toBe(disableAutoplay)
    }
    for (const disableAutoplay of ['true', 1, null]) {
      const data = { disableAutoplay } as unknown as Partial<SettingsSnapshot>
      expect(getSettingsSnapshot(data).disableAutoplay).toBe(false)
      expect(normalizeSettings(data)?.disableAutoplay).toBe(false)
    }
  })

  it('defaults original video title setting off in snapshots', () => {
    expect(getSettingsSnapshot({}).showOriginalVideoTitle).toBe(false)
  })

  it('defaults show dislikes setting off in snapshots', () => {
    expect(getSettingsSnapshot({}).showDislikes).toBe(false)
  })

  it('stores browser bookmarks separately from favourite site shortcuts', () => {
    expect(getSettingsSnapshot({}).webBookmarks).toEqual([])
    const saved = { name: 'Example', url: 'https://example.com' }
    const snapshot = getSettingsSnapshot({ favoriteSites: [], webBookmarks: [saved] })
    expect(snapshot.favoriteSites).toEqual([])
    expect(snapshot.webBookmarks).toEqual([saved])
    expect(normalizeSettings({ webBookmarks: [saved, null] } as unknown as Partial<SettingsSnapshot>)?.webBookmarks)
      .toEqual([saved])
  })

  it('adds the streaming sites once, keeping the user own list and removals', () => {
    const mine = { name: 'Mon site', url: 'https://mon.site/' }
    const known = { name: 'Doublon', url: 'https://www.zagziv.com/stream' }
    const migrated = normalizeSettings({
      favoriteSites: [mine, known],
      pkStreamSitesV1: true,
    } as unknown as Partial<SettingsSnapshot>)
    const urls = (migrated!.favoriteSites ?? []).map((site) => site.url)
    // The custom sites stay first, every asked site lands once, and a www
    // variant of a known host is not duplicated.
    expect(urls.filter((url) => url.includes('zagziv.com'))).toHaveLength(1)
    expect(urls.some((url) => url === 'https://zagziv.com/')).toBe(false)
    expect(urls.filter((url) => url.includes('purstream'))).toHaveLength(2)
    for (const url of ['senpai-stream.center', 'coflix.mom', 'senpai-wiki.com', 'fstream.info']) {
      expect(urls.some((item) => item.includes(url))).toBe(true)
    }
    expect(urls.some((item) => item.includes('papadustreami.quest'))).toBe(true)
    expect((migrated!.favoriteSites ?? [])[0]).toEqual(mine)
    expect(migrated!.pkStreamSitesV2).toBe(true)
    expect(migrated!.pkStreamSitesV3).toBe(true)
    // With the flag stored, a removed site stays removed.
    const kept = normalizeSettings({
      favoriteSites: [mine],
      pkStreamSitesV1: true,
      pkStreamSitesV2: true,
      pkStreamSitesV3: true,
    } as unknown as Partial<SettingsSnapshot>)
    expect(kept!.favoriteSites).toEqual([mine])
  })

  it('adds PapaduStream once without bringing back a site removed earlier', () => {
    const mine = { name: 'Mon site', url: 'https://mon.site/' }
    const migrated = normalizeSettings({
      favoriteSites: [mine],
      pkStreamSitesV1: true,
      pkStreamSitesV2: true,
    } as unknown as Partial<SettingsSnapshot>)
    expect(migrated!.favoriteSites).toEqual([mine, { name: 'PapaduStream', url: 'https://papadustreami.quest/' }])
    expect(migrated!.pkStreamSitesV3).toBe(true)
    // A www variant already in the list is not duplicated.
    const variant = normalizeSettings({
      favoriteSites: [{ name: 'Papadu', url: 'https://www.papadustreami.quest/films' }],
      pkStreamSitesV1: true,
      pkStreamSitesV2: true,
    } as unknown as Partial<SettingsSnapshot>)
    expect(variant!.favoriteSites).toHaveLength(1)
  })

  it('defaults desktop sidebar autohide setting off in snapshots', () => {
    expect(getSettingsSnapshot({}).autoHideSidebar).toBe(false)
  })

  it('defaults pull to refresh setting on in snapshots', () => {
    expect(getSettingsSnapshot({}).pullToRefreshEnabled).toBe(true)
  })

  it('defaults text zoom to 100 in snapshots', () => {
    expect(getSettingsSnapshot({}).defaultZoom).toBe(100)
  })

  it('defaults double-tap translation off with no target language', () => {
    expect(getSettingsSnapshot({}).translateComments).toBe(false)
    expect(getSettingsSnapshot({}).translationTargetLanguage).toBeNull()
  })

  it('normalizes missing original video title setting to false', () => {
    const settings = normalizePartialSettings()
    expect(settings?.showOriginalVideoTitle).toBe(false)
  })

  it('normalizes missing show dislikes setting to false', () => {
    const settings = normalizePartialSettings()
    expect(settings?.showDislikes).toBe(false)
  })

  it('normalizes missing desktop sidebar autohide setting to false', () => {
    const settings = normalizePartialSettings()
    expect(settings?.autoHideSidebar).toBe(false)
  })

  it('normalizes missing pull to refresh setting to true', () => {
    const settings = normalizePartialSettings()
    expect(settings?.pullToRefreshEnabled).toBe(true)
  })

  it('normalizes missing text zoom to 100', () => {
    const settings = normalizePartialSettings()
    expect(settings?.defaultZoom).toBe(100)
  })

  it('normalizes invalid double-tap translation settings', () => {
    const settings = normalizeSettings<Partial<SettingsSnapshot>>({
      translateComments: undefined,
      translationTargetLanguage: '   ',
    })
    expect(settings?.translateComments).toBe(false)
    expect(settings?.translationTargetLanguage).toBeNull()
  })

  it('carries the old mini player corner over to a position', () => {
    const settings = normalizeSettings({ miniPlayerCorner: 'top-left' } as Partial<SettingsSnapshot>)
    expect(settings?.miniPlayerPosition).toEqual({ x: 0, y: 0 })
    expect(getSettingsSnapshot({}).miniPlayerPosition).toEqual({ x: 1, y: 1 })
  })

  it('clamps an out-of-range mini player position', () => {
    const settings = normalizeSettings<Partial<SettingsSnapshot>>({ miniPlayerPosition: { x: 2, y: -1 } })
    expect(settings?.miniPlayerPosition).toEqual({ x: 1, y: 0 })
  })

  it('uses dark for new and legacy defaults without losing a saved choice', () => {
    expect(getSettingsSnapshot({}).theme).toBe('dark')
    const migrated = normalizeSettings<Partial<SettingsSnapshot>>({ theme: null })
    expect(migrated?.theme).toBe('dark')
    expect(normalizeSettings<Partial<SettingsSnapshot>>({ theme: 'light' })?.theme).toBe('light')
    const later = normalizeSettings<Partial<SettingsSnapshot>>({ ...migrated, theme: null })
    expect(getSettingsSnapshot(later).theme).toBeNull()
  })

  it('preserves the mini player preference after its migration', () => {
    const data = normalizeSettings<Partial<SettingsSnapshot>>({ pkMiniPlayerV1: true, miniPlayer: false })
    expect(data?.miniPlayer).toBe(false)
  })

  it('defaults the YouTube history shortcut on without overriding an explicit choice', () => {
    expect(getSettingsSnapshot({}).showHistoryButtonInHeader).toBe(true)
    const saved = normalizeSettings<Partial<SettingsSnapshot>>({
      pkToolbarV1: true,
      showHistoryButtonInHeader: false,
    })
    expect(saved?.showHistoryButtonInHeader).toBe(false)
  })

  it('reduces the header to History and Watch Later once', () => {
    const legacy = normalizeSettings<Partial<SettingsSnapshot>>({
      showStarButtonInHeader: true,
      showWatchLaterButtonInHeader: false,
      showQueueButtonInHeader: true,
      pictureInPicture: false,
    })
    expect(legacy?.pkToolbarV1).toBe(true)
    expect(legacy?.showHistoryButtonInHeader).toBe(true)
    expect(legacy?.showWatchLaterButtonInHeader).toBe(true)
    expect(legacy?.showStarButtonInHeader).toBe(false)
    expect(legacy?.showQueueButtonInHeader).toBe(false)
    expect(legacy?.pictureInPicture).toBe(true)

    const custom = normalizeSettings<Partial<SettingsSnapshot>>({
      pkToolbarV1: true,
      showStarButtonInHeader: true,
    })
    expect(custom?.showStarButtonInHeader).toBe(true)
  })

  it('hides the social services by default and clears the old default once', () => {
    expect(getSettingsSnapshot({}).webServices).toEqual([])
    const migrated = normalizeSettings<Partial<SettingsSnapshot>>({
      webServices: ['x', 'instagram', 'facebook'],
    })
    expect(migrated?.webServices).toEqual([])
    expect(migrated?.pkWebServicesV1).toBe(true)
    const kept = normalizeSettings<Partial<SettingsSnapshot>>({
      pkWebServicesV1: true,
      webServices: ['x'],
    })
    expect(kept?.webServices).toEqual(['x'])
  })

  it('defaults the service menu to the arc and only accepts the dock', () => {
    expect(getSettingsSnapshot({}).webServiceMenuLayout).toBe('arc')
    const dock = normalizeSettings<Partial<SettingsSnapshot>>({ webServiceMenuLayout: 'dock' })
    expect(dock?.webServiceMenuLayout).toBe('dock')
    const legacy = { webServiceMenuLayout: 'stickers' } as unknown as Partial<SettingsSnapshot>
    expect(getSettingsSnapshot(legacy).webServiceMenuLayout).toBe('arc')
    expect(normalizeSettings(legacy)?.webServiceMenuLayout).toBe('arc')
  })
})
