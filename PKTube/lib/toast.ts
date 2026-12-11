import { toast } from 'react-hot-toast'
import { Appearance } from 'react-native'
import { getToastColors } from './toast-theme'

export function showToast(msg: string) {
  // No upstream branding may leak from an error string into the UI.
  const text = msg.replace(/NouTube/gi, 'PKTube')
  // Appearance follows settings$.theme, falling back to the system scheme.
  const colors = getToastColors(Appearance.getColorScheme() !== 'light')
  toast(text, {
    icon: 'PK',
    style: { background: colors.background, color: colors.text },
  })
}
