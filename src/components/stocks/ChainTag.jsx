import clsx from 'clsx'
import { getChainIconUrl } from '@/lib/chains'
import { STOCK_ISSUERS } from '@/config/stocks'
import styles from './ChainTag.module.scss'

/**
 * An issuer named with its chain's logo: "(Base logo) Coinbase", "(Robinhood logo) Robinhood".
 * The logo carries the chain, so the text stays short; the chain's name is the image's title and
 * alt text for anyone who can't see it. No border: it sits inline in rows and cards.
 * `iconOnly` drops the text for tight spots (a card's footer); the name moves to the alt and title.
 * @param {{issuer: string, showChain?: boolean, iconOnly?: boolean, size?: 'sm'|'md', className?: string}} props
 */
export default function ChainTag({ issuer, showChain = false, iconOnly = false, size = 'sm', className }) {
  const config = STOCK_ISSUERS[issuer]
  if (!config) return null
  const icon = getChainIconUrl(config.chainId)
  if (iconOnly && icon) {
    const name = `${config.label} on ${config.chainName}`
    return (
      <span className={clsx(styles.tag, styles[`tag--${size}`], className)}>
        <img src={icon} alt={name} title={name} className={styles.tag__icon} />
      </span>
    )
  }
  return (
    <span className={clsx(styles.tag, styles[`tag--${size}`], className)}>
      {icon && <img src={icon} alt={showChain ? '' : config.chainName} title={config.chainName} className={styles.tag__icon} />}
      <span>
        {config.label}
        {showChain && <span className={styles.tag__chain}> on {config.chainName}</span>}
      </span>
    </span>
  )
}
