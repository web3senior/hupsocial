'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from './AppIcon.module.scss'

// One width for every slot, so a picture encoded for a card is already there for the app's page
const ICON_WIDTH = 192

export const appIconUrl = (logo) => resolveStorageImageUrl(logo, { width: ICON_WIDTH })

// On a server-rendered page a picture can fail before React listens for it. Asking for it again
// makes it fail again, this time with onError there to hear it.
const askAgain = (image) => {
  if (!image?.complete || image.naturalWidth) return
  const { src } = image
  image.src = src
}

/**
 * App Icon
 * An app's picture, or the first letter of its name when it has none or the picture won't load.
 * Decorative: the name is always written next to it.
 * @param {string} props.name
 * @param {string|null} props.logo
 * @param {number} [props.size=52] Side in px; the corners and the letter keep their proportion.
 */
export default function AppIcon({ name, logo, size = 52, className }) {
  const src = appIconUrl(logo)
  const [brokenSrc, setBrokenSrc] = useState(null)

  return (
    <span className={clsx(styles.icon, className)} style={{ '--app-icon-size': `${size}px` }} aria-hidden="true">
      {src && src !== brokenSrc ? <img ref={askAgain} src={src} alt="" loading="lazy" onError={() => setBrokenSrc(src)} /> : ([...(name || '?')][0] ?? '?')}
    </span>
  )
}
