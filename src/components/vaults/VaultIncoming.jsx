import { Spinner } from '@/components/Loading'
import { formatAmount, formatPair } from '@/lib/launchpad/format'
import styles from './VaultShell.module.scss'

const ZERO = { quote: 0n, coins: 0n }
const sum = (rows) => rows.reduce((total, row) => ({ quote: total.quote + row.amounts.quote, coins: total.coins + row.amounts.coins }), ZERO)
const hasAny = (amounts) => amounts.quote > 0n || amounts.coins > 0n

/** `0.0008 ETH + 1.1M NYAN`, leaving out a side that is zero. */
export const formatBoth = (amounts, pair, coin) =>
  [amounts.quote > 0n && formatPair(amounts.quote, pair), amounts.coins > 0n && `${formatAmount(amounts.coins, coin)} ${coin.symbol}`]
    .filter(Boolean)
    .join(' + ') || `0 ${pair.symbol}`

/**
 * Money on its way into a vault but not counted by it yet: fees still in the pool, fees the locker
 * credited to the vault, and transfers the vault has not noticed. One button moves all of it, and
 * says how much.
 * @param {Array} rows `[{ label, amounts: { quote, coins } }]`; rows at zero are left out.
 */
export default function VaultIncoming({ rows, pair, coin, actionLabel, idleNote, address, busy, working, onBringIn, onConnect }) {
  const shown = rows.filter((row) => hasAny(row.amounts))
  if (!shown.length) return idleNote ? <p className={styles.card__note}>{idleNote}</p> : null
  const total = sum(shown)
  return (
    <section className={styles.incoming} aria-label="Coming in">
      <span className={styles.card__label}>Waiting to come in</span>
      <dl className={styles.card__stats}>
        {shown.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{formatBoth(row.amounts, pair, coin)}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className={styles.card__button} disabled={busy} onClick={address ? onBringIn : onConnect}>
        {working ? <Spinner size={16} color="currentColor" label={working} /> : address ? `${actionLabel} ${formatBoth(total, pair, coin)}` : 'Connect a wallet to bring it in'}
      </button>
      <p className={styles.card__note}>Anyone can do this. Your wallet may ask you to confirm more than one step.</p>
    </section>
  )
}
