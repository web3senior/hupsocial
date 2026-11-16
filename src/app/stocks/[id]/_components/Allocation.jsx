'use client'

import clsx from 'clsx'
import StockLogo from '@/components/stocks/StockLogo'
import { bpsLabel } from '@/lib/stocks/basket'
import styles from './Allocation.module.scss'

/**
 * A basket's weights: one stacked bar (targets) and the table that labels it, with current
 * weights and drift beside each target once the basket holds something. The table is the
 * accessible view of the bar, so the bar itself is hidden from assistive tech.
 *
 * Hues come from the eight-slot categorical palette in Allocation.module.scss, assigned by the
 * holding's position in the targets — the same stock keeps its colour when holdings change.
 * Cash is neutral grey, never a categorical hue.
 */
export default function Allocation({ rows, cashBps, currentCashBps, capBps, cashSymbol, capped = [] }) {
  const hasCurrent = rows.some((row) => row.currentBps !== undefined)
  // Picks the research scored above the owner's cap, held down to it: the proof the limit held
  const cappedOf = new Map(capped.map((item) => [item.address, item]))

  return (
    <div className={styles.allocation}>
      <div className={styles.allocation__bar} aria-hidden="true">
        {rows.map((row, index) =>
          row.targetBps > 0 ? (
            <span
              key={row.address}
              className={clsx(styles.allocation__segment, styles[`allocation__segment--s${index + 1}`])}
              style={{ flexGrow: row.targetBps }}
              title={`${row.ticker} ${bpsLabel(row.targetBps)}`}
            />
          ) : null,
        )}
        {cashBps > 0 && <span className={clsx(styles.allocation__segment, styles['allocation__segment--cash'])} style={{ flexGrow: cashBps }} title={`${cashSymbol} ${bpsLabel(cashBps)}`} />}
      </div>

      <table className={styles.allocation__table}>
        <thead>
          <tr>
            <th scope="col">Holding</th>
            <th scope="col">Target</th>
            {hasCurrent && <th scope="col">Now</th>}
            {hasCurrent && <th scope="col">Drift</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const over = hasCurrent && row.currentBps > capBps && row.targetBps > 0
            return (
              <tr key={row.address}>
                <th scope="row">
                  <span className={styles.allocation__holding}>
                    <span className={clsx(styles.allocation__swatch, styles[`allocation__swatch--s${index + 1}`])} />
                    <StockLogo src={row.logo} ticker={row.ticker} className={styles.allocation__logo} />
                    <span className={styles.allocation__names}>
                      <strong>{row.ticker}</strong>
                      <span>{row.name}</span>
                      {cappedOf.has(row.address) && (
                        <span className={styles.allocation__capped}>
                          Scored {bpsLabel(cappedOf.get(row.address).wouldBps)}, held at your {bpsLabel(capBps)} cap
                        </span>
                      )}
                    </span>
                  </span>
                </th>
                <td>{bpsLabel(row.targetBps)}</td>
                {hasCurrent && (
                  <td className={clsx(over && styles['allocation__cell--alert'])}>
                    {bpsLabel(row.currentBps ?? 0)}
                    {over && <span className={styles.allocation__flag}> over cap</span>}
                  </td>
                )}
                {hasCurrent && <td>{row.currentBps === undefined ? '—' : `${row.currentBps - row.targetBps > 0 ? '+' : ''}${bpsLabel(row.currentBps - row.targetBps)}`}</td>}
              </tr>
            )
          })}
          <tr>
            <th scope="row">
              <span className={styles.allocation__holding}>
                <span className={clsx(styles.allocation__swatch, styles['allocation__swatch--cash'])} />
                <span className={styles.allocation__names}>
                  <strong>{cashSymbol}</strong>
                  <span>Cash reserve</span>
                </span>
              </span>
            </th>
            <td>{bpsLabel(cashBps)}</td>
            {hasCurrent && <td>{bpsLabel(currentCashBps ?? 0)}</td>}
            {hasCurrent && <td>{currentCashBps === undefined ? '—' : `${currentCashBps - cashBps > 0 ? '+' : ''}${bpsLabel(currentCashBps - cashBps)}`}</td>}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
