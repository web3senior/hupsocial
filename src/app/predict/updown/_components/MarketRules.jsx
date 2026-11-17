import { InfoIcon, ShieldCheckIcon } from '@phosphor-icons/react'
import styles from './UpDownBoard.module.scss'
import { MIN_ROUNDS, POT_SHARE_BPS, PRIZE_SPLIT } from '@/config/updownPot'

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
// The exchanges the keeper asks (cidex lib/updownSources.js); each coin uses the ones that list it
const EXCHANGES = 'Binance, Coinbase, Kraken, OKX, Bybit, KuCoin, Gate and MEXC'

/**
 * The market's rules in plain words, where its prices come from, and how to check them: the
 * contract on the explorer and, for a finished round, the exact quotes behind both of its prices.
 * @param {Object} props
 * @param {{ id: number, symbol: string, duration: number, firstEpoch: bigint }} props.market
 * @param {string} props.coinName
 * @param {string} props.contract HupUpDown address
 * @param {string|undefined} props.explorerUrl LUKSO explorer origin
 * @param {number} props.feeBps
 * @param {number} props.betLock Seconds before a round that betting closes
 * @param {{ epoch: number, outcome: 'up'|'down'|'void' }|null} props.pastRound The open past round
 */
export default function MarketRules({ market, coinName, contract, explorerUrl, feeBps, betLock, pastRound }) {
  const minutes = market.duration / 60
  const openedAt = Number(market.firstEpoch) * market.duration * 1000
  const audit = (epoch) => `/api/v1/updown/boundary?marketId=${market.id}&epoch=${epoch}`

  return (
    <section id="updown-rules" className={styles.updown__card} aria-label="Rules">
      <h2 className={styles.updown__cardTitle}>Rules</h2>
      <div className={styles.updown__rulesText}>
        <p>
          This market resolves to &quot;Up&quot; if the price of {coinName} at the end of the {minutes} minute round is greater than or equal to its
          price at the start of the round (the price to beat). Otherwise it resolves to &quot;Down&quot;.
        </p>
        <p>
          Each price is the average of the last 60 seconds of {market.symbol}/USD spot quotes, sampled every 2 seconds as the median across {EXCHANGES}{' '}
          (whichever list {market.symbol}), and posted onchain by Hup&apos;s price keeper at every round change. The chart, other exchanges or
          other price feeds don&apos;t decide the result; only the prices posted onchain do.
        </p>
        <p>
          You bet on the next round, and betting closes {betLock} seconds before it starts. Winners split the whole pot in LYX in proportion to
          their bets, minus a {feeBps / 100}% fee. If one side has no bets, or a price isn&apos;t posted in time, every bet in that round is
          refunded in full.
        </p>
        <p>
          <strong>Monthly pot:</strong> {POT_SHARE_BPS / 100}% of every settled round&apos;s pot comes out of that fee into a monthly pot. When the
          month ends (00:00 UTC on the 1st), the {PRIZE_SPLIT.length} wallets with the most profit across all Up or Down markets, with at least {MIN_ROUNDS}{' '}
          rounds bet, split it {PRIZE_SPLIT.join('/')}. Profit is what a wallet won minus what it staked in settled rounds.
        </p>
        <p>
          <strong>Market opened:</strong> {dateTime.format(openedAt)}
        </p>
      </div>

      <div className={styles.updown__source}>
        <span className={styles.updown__sourceIcon} aria-hidden="true">
          <ShieldCheckIcon size={22} weight="fill" />
        </span>
        <div className={styles.updown__sourceBody}>
          <span className={styles.updown__label}>Resolution source</span>
          {explorerUrl ? (
            <a href={`${explorerUrl}/address/${contract}`} target="_blank" rel="noopener noreferrer">
              HupUpDown on LUKSO · {contract.slice(0, 6)}…{contract.slice(-4)} ↗
            </a>
          ) : (
            <code>{contract}</code>
          )}
          {pastRound && (
            <span className={styles.updown__muted}>
              Check this round&apos;s prices:{' '}
              <a href={audit(pastRound.epoch)} target="_blank" rel="noopener noreferrer">
                start
              </a>{' '}
              ·{' '}
              <a href={audit(pastRound.epoch + 1)} target="_blank" rel="noopener noreferrer">
                end
              </a>
            </span>
          )}
        </div>
      </div>

      <p className={styles.updown__alert}>
        <InfoIcon size={16} weight="fill" aria-hidden="true" />
        Live prices on the chart may be delayed by a few seconds. Rounds settle only on the prices posted onchain at each round change.
      </p>

      {pastRound && (
        <p className={styles.updown__finalOutcome}>
          Final outcome: {pastRound.outcome === 'void' ? 'Refunded' : pastRound.outcome === 'up' ? 'Up' : 'Down'}
        </p>
      )}
    </section>
  )
}
