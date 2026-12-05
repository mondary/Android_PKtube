(kind, data = window.ytInitialData) => {
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { return [] }
  }
  if (!data || !data.contents) return []

  const items = new Map()
  const text = value => typeof value === 'string' ? value : value?.simpleText || value?.content ||
    value?.runs?.map(run => run.text || '').join('') || ''
  const image = value => (value?.thumbnails || value?.sources || []).find(image => image.width >= 160)?.url ||
    (value?.thumbnails || value?.sources || [])[0]?.url || ''

  function addVideo(card) {
    const command = card.navigationEndpoint || card.onTap?.innertubeCommand ||
      card.rendererContext?.commandContext?.onTap?.innertubeCommand
    const id = card.videoId || command?.watchEndpoint?.videoId || command?.reelWatchEndpoint?.videoId ||
      (card.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' ? card.contentId : '')
    if (!/^[\w-]{11}$/.test(id || '') || items.has(id) || card.isPlayable === false) return
    const title = text(card.title || card.headline || card.overlayMetadata?.primaryText ||
      card.metadata?.lockupMetadataViewModel?.title)
    if (!title) return
    const artwork = image(card.thumbnail || card.thumbnailViewModel) || image(
      card.contentImage?.thumbnailViewModel?.image || card.thumbnailViewModel?.image,
    )
    items.set(id, {
      id, title,
      subtitle: text(card.shortBylineText || card.longBylineText || card.ownerText),
      artwork,
    })
  }

  function addPlaylist(card) {
    const metadata = card.metadata?.lockupMetadataViewModel
    const command = card.navigationEndpoint || card.rendererContext?.commandContext?.onTap?.innertubeCommand
    const browseId = command?.browseEndpoint?.browseId || ''
    const id = card.playlistId || (browseId.startsWith('VL') ? browseId.slice(2) : '') ||
      (card.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ? card.contentId : '')
    if (!/^[\w-]{2,100}$/.test(id || '') || id === 'WL' || items.has(id)) return
    const title = text(card.title || metadata?.title)
    if (!title) return
    const artwork = image(card.thumbnail || card.thumbnails?.[0]) ||
      image(card.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image)
    items.set(id, { id, title, artwork })
  }

  const videoKeys = new Set([
    'videoRenderer', 'videoWithContextRenderer', 'compactVideoRenderer', 'playlistVideoRenderer',
    'playlistPanelVideoRenderer', 'gridVideoRenderer', 'shortsLockupViewModel', 'reelItemRenderer',
  ])
  const playlistKeys = new Set(['playlistRenderer', 'gridPlaylistRenderer', 'compactPlaylistRenderer'])
  function walk(node) {
    if (!node || typeof node !== 'object' || items.size >= 100) return
    for (const [key, child] of Object.entries(node)) {
      // Suggested playlists, ads and menu endpoints aren't items in this folder.
      if (/^(adSlot|promoted|menu|secondaryResults)/i.test(key)) continue
      if (kind === 'playlist' && (playlistKeys.has(key) || key === 'lockupViewModel')) addPlaylist(child)
      else if (kind === 'video' && (videoKeys.has(key) || key === 'lockupViewModel')) addVideo(child)
      else walk(child)
      if (items.size >= 100) break
    }
  }
  walk(data.contents)
  return [...items.values()]
}
