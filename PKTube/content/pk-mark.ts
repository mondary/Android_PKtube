import { PK_MARK_DATA_URI } from '../lib/pk-mark'

export const PK_MARK_CLASS = '_nou_pk_mark'
export const PK_MARK_HTML = `<span class="${PK_MARK_CLASS}" aria-hidden="true"></span>`
const STYLE_ID = 'pktube-pk-mark-css'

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
  `
  ;(document.head || document.documentElement).appendChild(style)
}

/** Appends the badge to an element whose text was just replaced. */
export function appendPkMark(parent: HTMLElement) {
  const mark = document.createElement('span')
  mark.className = PK_MARK_CLASS
  mark.setAttribute('aria-hidden', 'true')
  parent.appendChild(mark)
}
