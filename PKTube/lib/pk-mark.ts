/**
 * The small PK mark that used to be the upstream otter emoji. It is a drawn
 * badge, not the letters "PK" appended to a label, so the menu text stays
 * readable and the mark can be reused by the in-page player and the web toast.
 */
export const PK_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="9" fill="#4f46e5"/>
  <text x="16" y="21.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="700" fill="#fff">PK</text>
</svg>`

export const PK_MARK_DATA_URI = `data:image/svg+xml,${encodeURIComponent(PK_MARK_SVG)}`
