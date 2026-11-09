import { shortAddress } from '@/lib/launchpad/format'
import { vaultFeeStatus } from '@/lib/vaultFeeStatus'
import styles from './VaultShell.module.scss'

/**
 * The technical side of a vault, folded away: its address, where its fees are verified from, and
 * any extra settings the page passes as children.
 */
export default function VaultDetails({ vault, network, destination, supported, children }) {
  const status = vaultFeeStatus({ destination, vault, supported })
  const link = (address) => (
    <a href={`${network.explorer}/address/${address}`} target="_blank" rel="noreferrer" title={address}>{shortAddress(address, 6)} ↗</a>
  )
  return (
    <details className={styles.details}>
      <summary>Vault details</summary>
      <p className={styles.card__note}>{status.note}</p>
      <dl className={styles.card__stats}>
        <div><dt>Vault</dt><dd>{link(vault)}</dd></div>
        {destination && (
          <>
            <div><dt>Creator fee recipient</dt><dd>{link(destination.recipient)}</dd></div>
            <div><dt>Fee source</dt><dd>{link(destination.locker)} · Hup fee locker</dd></div>
            {destination.blockNumber != null && <div><dt>Checked at block</dt><dd>{destination.blockNumber.toString()}</dd></div>}
          </>
        )}
        {children}
      </dl>
    </details>
  )
}
