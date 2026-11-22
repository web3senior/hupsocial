import { useState } from 'react'
import clsx from 'clsx'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { coinInfo } from '@/config/updownCoins'
import CoinLogo from './CoinLogo'
import styles from './UpDownBoard.module.scss'

export const lengthLabel = (seconds) =>
  seconds === 2_592_000
    ? '1mo'
    : seconds % 604_800 === 0
      ? `${seconds / 604_800}w`
      : seconds % 86_400 === 0
        ? `${seconds / 86_400}d`
        : seconds % 3600 === 0
          ? `${seconds / 3600}h`
          : `${seconds / 60}m`
/** A round length as a tab label: "5 Min", "1 Hour", "1 Day", "1 Week", "1 Month". */
const lengthTab = (seconds) => {
  const plural = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'}`
  if (seconds === 2_592_000) return '1 Month'
  if (seconds % 604_800 === 0) return plural(seconds / 604_800, 'Week')
  if (seconds % 86_400 === 0) return plural(seconds / 86_400, 'Day')
  if (seconds % 3600 === 0) return plural(seconds / 3600, 'Hour')
  return `${seconds / 60} Min`
}

/**
 * Every open market, grouped by round length, with how the next round leans: the share of its pot
 * on Up. Picking one switches the board to it.
 * @param {{
 *   markets: Array<{ id: number, symbol: string, duration: number }>,
 *   nextRounds: Record<number, { upPool: bigint, downPool: bigint }>,
 *   selectedId: number,
 *   onSelect: (id: number) => void,
 * }} props
 */
export default function MarketsList({ markets, nextRounds, selectedId, onSelect }) {
  const lengths = [...new Set(markets.map((market) => market.duration))].sort((a, b) => a - b)
  const selected = markets.find((market) => market.id === selectedId)
  const [length, setLength] = useState(selected?.duration ?? lengths[0])
  const shownLength = lengths.includes(length) ? length : lengths[0]

  return (
    <section className={styles.updown__card} aria-label="Markets">
      <h2 className={styles.updown__cardTitle}>Markets</h2>
      {lengths.length > 1 && (
        <SegmentedControl
          label="Round length"
          size="sm"
          fullWidth
          options={lengths.map((seconds) => ({ value: String(seconds), label: lengthTab(seconds) }))}
          value={String(shownLength)}
          onChange={(value) => setLength(Number(value))}
        />
      )}
      <ul className={styles.updown__markets}>
        {markets
          .filter((market) => market.duration === shownLength)
          .map((market) => {
            const round = nextRounds[market.id]
            const pot = round ? round.upPool + round.downPool : 0n
            const upShare = pot > 0n ? Math.round((Number(round.upPool) / Number(pot)) * 100) : null
            return (
              <li key={market.id}>
                <button
                  type="button"
                  className={clsx(styles.updown__marketRow, market.id === selectedId && styles['updown__marketRow--active'])}
                  aria-current={market.id === selectedId ? 'true' : undefined}
                  onClick={() => onSelect(market.id)}
                >
                  <CoinLogo symbol={market.symbol} size={40} />
                  <span className={styles.updown__marketName}>
                    {coinInfo(market.symbol).name} Up or Down · {lengthLabel(market.duration)}
                  </span>
                  <span className={styles.updown__marketOdds}>
                    <strong>{upShare === null ? '—' : `${upShare}%`}</strong>
                    <span>Up</span>
                  </span>
                </button>
              </li>
            )
          })}
      </ul>
    </section>
  )
}
