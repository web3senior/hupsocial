import clsx from 'clsx'
import { coinInfo } from '@/config/updownCoins'
import styles from './CoinLogo.module.scss'

/**
 * A coin's mark: its SVG from /public when config/updownCoins.js has one, otherwise a monogram on
 * the coin's brand colour, so any ticker the admin lists still renders.
 * @param {{ symbol: string, size?: number, className?: string }} props
 */
export default function CoinLogo({ symbol, size = 40, className }) {
  const coin = coinInfo(symbol)
  return (
    <span
      className={clsx(styles.logo, coin.logo && styles[coin.tile ? 'logo--tile' : 'logo--image'], className)}
      style={{ '--coin-size': `${size}px`, '--coin-color': coin.color }}
      aria-hidden="true"
    >
      {coin.logo ? (
        // A tiny local SVG: next/image would add a loader round trip for nothing
        // eslint-disable-next-line @next/next/no-img-element
        <img src={coin.logo} alt="" />
      ) : (
        symbol.charAt(0)
      )}
    </span>
  )
}
