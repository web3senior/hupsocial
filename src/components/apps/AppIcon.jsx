'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from './AppIcon.module.scss'

// One width for every slot, so a picture encoded for a card is already there for the app's page
const ICON_WIDTH = 192

export const appIconUrl = (logo) => resolveStorageImageUrl(logo, { width: ICON_WIDTH })

// One name always gives the same colour, so a letter is as easy to find again as a picture
const hueOf = (name) => [...name].reduce((hue, letter) => (hue * 31 + letter.codePointAt(0)) % 360, 0)

/** The colours an app wears where it has no picture to take them from. */
export const appHueStyle = (name) => ({ '--app-hue': hueOf(name || '') })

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
  const hasPicture = Boolean(src) && src !== brokenSrc

  return (
    <span className={clsx(styles.icon, !hasPicture && styles['icon--letter'], className)} style={{ '--app-icon-size': `${size}px`, ...appHueStyle(name) }} aria-hidden="true">
      {hasPicture ? <img ref={askAgain} src={src} alt="" loading="lazy" onError={() => setBrokenSrc(src)} /> : ([...(name || '?')][0] ?? '?')}
    </span>
  )
}
