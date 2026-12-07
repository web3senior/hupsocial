'use client'

import QRCode from 'qrcode'
import useSWRImmutable from 'swr/immutable'
import clsx from 'clsx'
import Shimmer from '@/components/ui/Shimmer'
import styles from './QrCode.module.scss'

// Dark on white whatever the theme: phone scanners read inverted codes poorly
const render = ([, value]) => QRCode.toDataURL(value, { margin: 0, width: 320, color: { dark: '#191B1A', light: '#ffffff' } })

/**
 * QR Code
 * A scannable code for any text (an address, a link), drawn once per value and kept. A value
 * starting with `/` is encoded as an absolute URL against the current origin, the way CopyButton
 * copies one, so a caller can hand over a route.
 * @param {Object} props
 * @param {string} props.value What the code encodes.
 * @param {string} props.label Alt text: what scanning it gives you.
 * @param {number} [props.size=160] Laid-out width and height in px.
 * @param {string} [props.className] Placement class from the consumer's module.
 */
export default function QrCode({ value, label, size = 160, className }) {
  const absolute = value?.startsWith('/') && typeof window !== 'undefined' ? new URL(value, window.location.origin).href : value
  const { data } = useSWRImmutable(absolute ? ['qr-code', absolute] : null, render)
  return (
    <div className={clsx(styles.qr, className)} style={{ '--qr-size': `${size}px` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawn in the browser */}
      {data ? <img className={styles.qr__image} src={data} alt={label} width={size} height={size} /> : <Shimmer className={styles.qr__image} />}
    </div>
  )
}
