'use client'

/**
 * @file components/island/DigRounds.jsx
 * @description The Treasure dialog's Rounds tab: who dug in each dig round of the past week,
 * and who didn't. Step back and forth through the rounds (each reads in UTC, when they turn, and
 * on your own clock); Dug lists everyone who dug, most digs first, with their points; Didn't dig
 * lists everyone who had dug that week but not in the round, with when they last did, marked
 * "Daily limit" when that UTC day's earlier round had already used up their 20 digs. You're
 * marked in either list. Open to everyone (lib/islandDig's readRoundReport).
 */

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import { sameAddress } from '@/lib/address'
import Profile from '@/components/Profile'
import { ContentSpinner } from '@/components/Loading'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { DIG_PERIOD_HOURS, DIG_PERIOD_TIMES } from '@/config/islandDig'
import { digWhen, roundLabel } from './digLog'
import styles from './DigRounds.module.scss'

const ROUNDS_URL = '/api/v1/islands/dig?round='
const count = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

const getJson = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()
  if (!result.success) throw new Error(result.error || 'Could not load the rounds')
  return result.data
}

/**
 * @param {string|undefined} props.address the connected wallet, marked "You" in the lists
 * @param {number} props.now the HUD's clock (ms), so times move on without rendering impurely
 */
export default function DigRounds({ address, now }) {
  // The round shown: null follows the one now
  const [round, setRound] = useState(null)
  const [filter, setFilter] = useState('dug')
  const { data, error } = useSWR(`${ROUNDS_URL}${round ?? 'now'}`, getJson, { refreshInterval: 60_000, keepPreviousData: true })

  if (error && !data) return <p className={styles.rounds__note}>{error.message}</p>
  if (!data) return <ContentSpinner />

  const index = data.rounds.findIndex((entry) => entry.round === data.round)
  const older = data.rounds[index + 1]
  const newer = index > 0 ? data.rounds[index - 1] : null
  const label = roundLabel(data.start)
  const live = data.round === data.now
  const rows = filter === 'dug' ? data.dug : data.missed
  const when = (at) => (now ? digWhen(at, now) : '')

  return (
    <section className={styles.rounds} aria-label="Dig rounds">
      <div className={styles.rounds__picker}>
        <button type="button" className={styles.rounds__step} onClick={() => setRound(older.round)} disabled={!older} aria-label="Earlier round" title="Earlier round">
          <CaretLeftIcon size={16} weight="bold" aria-hidden="true" />
        </button>
        <div className={styles.rounds__label}>
          <strong>
            {label.utc}
            {live && <span className={styles.rounds__live}>Now</span>}
          </strong>
          <span>{label.local}</span>
        </div>
        <button type="button" className={styles.rounds__step} onClick={() => setRound(newer.round === data.now ? null : newer.round)} disabled={!newer} aria-label="Later round" title="Later round">
          <CaretRightIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <SegmentedControl
        options={[
          { value: 'dug', label: `Dug · ${count.format(data.dug.length)}` },
          { value: 'missed', label: `Didn’t dig · ${count.format(data.missed.length)}` },
        ]}
        value={filter}
        onChange={setFilter}
        label="Show"
        size="sm"
        fullWidth
      />

      {!rows.length ? (
        <p className={styles.rounds__note}>
          {filter === 'dug' ? (live ? 'Nobody has dug this round yet. Be the first!' : 'Nobody dug this round.') : 'Everyone who dug this week dug this round too.'}
        </p>
      ) : (
        <ol className={styles.rounds__list}>
          {rows.map((row) => {
            const you = Boolean(address && sameAddress(row.wallet, address))
            return (
              <li key={row.wallet} className={clsx(styles.rounds__row, you && styles['rounds__row--you'])}>
                <span className={styles.rounds__who}>
                  <Profile creator={row.wallet} variant="compact" size={22} fingerprint={false} minimal badgeSize="xs" />
                  {you && <span className={styles.rounds__chip}>You</span>}
                </span>
                {filter === 'dug' ? (
                  <span className={styles.rounds__info}>
                    <strong>
                      ⛏️ {row.digs} · {count.format(row.points)} pts
                    </strong>
                    {row.lastAt && <span className={styles.rounds__time}>{when(row.lastAt)}</span>}
                  </span>
                ) : (
                  <span className={styles.rounds__info}>
                    {row.capped && <span className={clsx(styles.rounds__chip, styles['rounds__chip--limit'])}>Daily limit</span>}
                    <span className={styles.rounds__time}>last dug {when(row.beforeAt ?? row.lastAt)}</span>
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}

      <p className={styles.rounds__note}>
        Rounds turn every {DIG_PERIOD_HOURS} hours, at {DIG_PERIOD_TIMES}. Didn&rsquo;t dig lists everyone who dug in the past week but not this round; Daily limit means they had already dug {data.cap} times
        that UTC day, the most anyone can.
      </p>
    </section>
  )
}
