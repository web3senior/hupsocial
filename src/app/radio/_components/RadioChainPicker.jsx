'use client'

import clsx from 'clsx'
import { appChains } from '@/config/contracts'
import { networkColorStyle } from '@/lib/networkColors'
import styles from './RadioDialog.module.scss'

/** Every network whose coin Hup accepts: listed by the app and not a testnet (lib/onchainPayment.js). */
export const radioPaymentChains = appChains.filter((chain) => !chain.testnet)

// wagmi's config stamps iconUrl onto the shared chain objects; the inline `icon` SVG is the fallback
const chainIconFor = (chain) => chain.iconUrl || (chain.icon ? `data:image/svg+xml,${encodeURIComponent(chain.icon)}` : null)

/** The wallet's network when Hup accepts its coin, otherwise the first that does. */
export const defaultRadioChain = (walletChainId) =>
  radioPaymentChains.find((chain) => chain.id === walletChainId) ?? radioPaymentChains[0]

/**
 * Picks the network whose native coin pays. Chips rather than a select so the coin symbol is
 * visible before choosing.
 * @param {number} props.chainId
 * @param {(chain: object) => void} props.onChange
 * @param {object[]} [props.chains] Narrower set to offer; every payment network by default.
 * @param {boolean} [props.disabled]
 */
export default function RadioChainPicker({ chainId, onChange, chains = radioPaymentChains, disabled = false }) {
  return (
    <div className={styles.dialog__chains} role="radiogroup" aria-label="Pay with">
      {chains.map((chain) => {
        const icon = chainIconFor(chain)
        const selected = chain.id === chainId
        return (
          <button
            key={chain.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={clsx(styles.dialog__chain, selected && styles['dialog__chain--active'])}
            style={networkColorStyle(chain)}
            onClick={() => onChange(chain)}
            disabled={disabled}
          >
            {icon && <img src={icon} alt="" width={18} height={18} />}
            {/* Named by network: several of them pay in ETH */}
            <span>{chain.name}</span>
          </button>
        )
      })}
    </div>
  )
}
