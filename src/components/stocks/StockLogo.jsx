'use client'

import { useState } from 'react'
import clsx from 'clsx'
import styles from './StockLogo.module.scss'

/**
 * A stock's company logo, or its ticker's first letters when the issuers have none or the image
 * fails to load. The consumer's className sets the size; the monogram's letters scale with it.
 */
export default function StockLogo({ src, ticker, className, lazy = true }) {
  // The source that failed, so a new src gets its own try rather than inheriting the failure
  const [failedSrc, setFailedSrc] = useState(null)
  if (src && failedSrc !== src) {
    return <img src={src} alt="" className={className} loading={lazy ? 'lazy' : undefined} onError={() => setFailedSrc(src)} />
  }
  return (
    <span className={clsx(className, styles.monogram)} aria-hidden="true">
      <span className={styles.monogram__letters}>{String(ticker || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase()}</span>
    </span>
  )
}
