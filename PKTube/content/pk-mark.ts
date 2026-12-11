import { PK_MARK_DATA_URI } from '../lib/pk-mark'

export const PK_MARK_CLASS = '_nou_pk_mark'
export const PK_MARK_EMOJI_CLASS = '_nou_pk_mark_emoji'
const STYLE_ID = 'pktube-pk-mark-css'

type PkMark = 'badge' | 'whiskey'

function pkMarkKind(): PkMark {
  const settings = (window as any).NouTube?.getSettings?.()
  return settings?.pkMark === 'whiskey' ? 'whiskey' : 'badge'
}

/** Injects the tiny PK badge once; the menus and the player share it. */
export function installPkMarkStyle() {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .${PK_MARK_CLASS}{
      display:inline-block!important;
      width:16px!important;
      height:16px!important;
      margin-left:6px!important;
      vertical-align:-3px!important;
      background-image:url("${PK_MARK_DATA_URI}")!important;
      background-size:contain!important;
      background-repeat:no-repeat!important;
      flex:0 0 auto!important;
    }
    .${PK_MARK_EMOJI_CLASS}{
      width:auto!important;
      height:auto!important;
      background:none!important;
      font-size:16px!important;
      line-height:1!important;
      vertical-align:-2px!important;
    }
  `
  ;(document.head || document.documentElement).appendChild(style)
}

/** The mark as markup, for the template-built YouTube menus. */
export function pkMarkHtml(): string {
  return pkMarkKind() === 'whiskey'
    ? `<span class="${PK_MARK_CLASS} ${PK_MARK_EMOJI_CLASS}" aria-hidden="true">🥃</span>`
    : `<span class="${PK_MARK_CLASS}" aria-hidden="true"></span>`
}

/** Appends the mark to an element whose text was just replaced. */
export function appendPkMark(parent: HTMLElement) {
  const mark = document.createElement('span')
  mark.className = PK_MARK_CLASS
  mark.setAttribute('aria-hidden', 'true')
  if (pkMarkKind() === 'whiskey') {
    mark.classList.add(PK_MARK_EMOJI_CLASS)
    mark.textContent = '🥃'
  }
  parent.appendChild(mark)
}
