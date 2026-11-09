import clsx from 'clsx'
import { vaultFeeStatus } from '@/lib/vaultFeeStatus'
import styles from './VaultShell.module.scss'

/** The fee connection at a glance: two badges. The long explanation lives in VaultDetails. */
export default function VaultFeeStatus({ destination, vault, supported }) {
  const status = vaultFeeStatus({ destination, vault, supported })
  return (
    <div className={styles.feeStatus__badges} aria-label="Creator fee connection" aria-live="polite" title={status.note}>
      <span className={clsx(styles.feeStatus__badge, styles[`feeStatus__badge--${status.tone}`])}>{status.connection}</span>
      <span className={clsx(styles.feeStatus__badge, { [styles['feeStatus__badge--locked']]: status.tone === 'locked', [styles['feeStatus__badge--changeable']]: status.tone === 'changeable' })}>{status.lock}</span>
    </div>
  )
}
