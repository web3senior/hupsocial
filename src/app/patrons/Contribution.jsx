'use client'

import { usePatronSettings } from '@/hooks/usePatronSettings'
import { resolveChain } from '@/lib/chains'
import { txExplorerUrl } from '@/lib/explorer'
import { patronDollars } from '@/lib/patrons'
import styles from './page.module.scss'

/** What a supporter sees once their transfer is confirmed: the receipt, and whether to show it. */
export default function Contribution({ contribution, onShare }) {
  const { wallet, data, save, saving, error } = usePatronSettings()
  const chain = resolveChain(contribution.chainId)
  const explorer = txExplorerUrl({
    network_id: contribution.chainId,
    tx_hash: contribution.txHash,
    explorer_url: chain?.blockExplorers?.default?.url,
  })
  // Only the wallet that paid can sign for its own visibility.
  const canShow = wallet === contribution.wallet && data?.available && !data.visible
  const shown = wallet === contribution.wallet && data?.visible

  return (
    <>
      <p>
        <strong className={styles.patrons__amount}>{patronDollars(contribution.cents)}</strong>
        Your contribution is confirmed and helps build Hup.
      </p>
      {explorer && (
        <a href={explorer} target="_blank" rel="noopener noreferrer">
          View on {chain.name} <span aria-hidden="true">↗</span>
        </a>
      )}
      <div role="status">
        {shown && <p>Your contributions are visible on this page.</p>}
      </div>
      {canShow && (
        <>
          <p>Your amount is hidden on Hup. Showing it lists you on this page and applies to all past and future contributions from this wallet. You can hide them again at any time.</p>
          <button type="button" className={styles.patrons__action} disabled={saving} onClick={() => save('visibility', true)}>
            {saving ? 'Signing…' : 'Show my contribution'}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={saving} onClick={onShare}>Share on Hup</button>
    </>
  )
}
