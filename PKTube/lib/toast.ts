import { createElement } from 'react'
import { toast } from 'react-hot-toast'
import { Appearance } from 'react-native'
import { getToastColors } from './toast-theme'
import { PK_MARK_DATA_URI } from './pk-mark'
import { settings$ } from '@/states/settings'

export function showToast(msg: string) {
  // No upstream branding may leak from an error string into the UI.
  const text = msg.replace(/NouTube/gi, 'PKTube')
  // Appearance follows settings$.theme, falling back to the system scheme.
  const colors = getToastColors(Appearance.getColorScheme() !== 'light')
  const icon = settings$.pkMark.get() === 'whiskey'
    ? createElement('span', { style: { fontSize: 20 } }, '🥃')
    : createElement('img', { src: PK_MARK_DATA_URI, width: 20, height: 20, alt: '' })
  toast(text, {
    icon,
    style: { background: colors.background, color: colors.text },
  })
}
