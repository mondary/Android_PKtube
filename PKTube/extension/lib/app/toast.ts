/*
 * Replaces `@/lib/toast`. react-hot-toast needs a DOM, and half of what imports
 * this ends up in the background, so the toaster is loaded only when there is a
 * document to render into.
 */
import { createElement } from 'react'
import { PK_MARK_DATA_URI } from '@/lib/pk-mark'
import { settings$ } from '@/states/settings'

export function showToast(msg: string) {
  if (typeof document === 'undefined') {
    console.log('[NouTube]', msg)
    return
  }

  void import('react-hot-toast').then(({ toast }) => {
    const icon = settings$.pkMark.get() === 'whiskey'
      ? createElement('span', { style: { fontSize: 20 } }, '🥃')
      : createElement('img', { src: PK_MARK_DATA_URI, width: 20, height: 20, alt: '' })
    toast(msg, { icon })
  })
}
