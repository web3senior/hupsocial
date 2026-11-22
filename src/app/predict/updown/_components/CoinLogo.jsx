'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { coinInfo, coinLogoUrl } from '@/config/updownCoins'
import styles from './CoinLogo.module.scss'

/**
 * A coin's mark: /public/coins/<ticker>.svg (lowercase, e.g. zec.svg), so a new coin's logo is
 * just a file dropped in that folder. When there is no such file the image fails to load and a
 * monogram on the coin's brand colour shows instead, so any ticker the admin lists still renders.
 * @param {{ symbol: string, size?: number, className?: string }} props
 */
export default function CoinLogo({ symbol, size = 40, className }) {
  const coin = coinInfo(symbol)
  // Keyed by symbol, so a reused component retries the file for its new coin
  const [missing, setMissing] = useState(null)
  const hasLogo = missing !== symbol
  const imageRef = useRef(null)

  // A server-rendered image can fail before hydration, when React isn't listening for onError yet
  useEffect(() => {
    const image = imageRef.current
    if (image?.complete && image.naturalWidth === 0) {
      const id = setTimeout(() => setMissing(symbol), 0)
      return () => clearTimeout(id)
    }
    return undefined
  }, [symbol])

  return (
    <span
      className={clsx(styles.logo, hasLogo && styles[coin.tile ? 'logo--tile' : 'logo--image'], className)}
      style={{ '--coin-size': `${size}px`, '--coin-color': coin.color }}
      aria-hidden="true"
    >
      {hasLogo ? (
        // A tiny local SVG: next/image would add a loader round trip for nothing
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={imageRef} src={coinLogoUrl(symbol)} alt="" onError={() => setMissing(symbol)} />
      ) : (
        symbol.charAt(0)
      )}
    </span>
  )
}
