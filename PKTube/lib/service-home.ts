import { ui$, updateUrl } from '@/states/ui'
import { getBrowseWebview, hidePlayer, isSplitWatchEnabled } from './split-view'
import { isAndroid } from './utils'

/** An explicit Home tap must navigate even if the last requested URL is still Home. */
export function openServiceHome(url: string) {
  const browse = getBrowseWebview()
  if (!isAndroid || !browse) return updateUrl(url)
  if (isSplitWatchEnabled()) hidePlayer()
  if (ui$.url.get() !== url) return updateUrl(url)
  void browse.loadUrl(url)
}
