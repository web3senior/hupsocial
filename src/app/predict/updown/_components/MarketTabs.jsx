'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { useReadContracts } from 'wagmi'
import { isAddressEqual, parseEther } from 'viem'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import updownAbi from '@/abis/HupUpDown.json'
import { useProfile } from '@/hooks/useProfile'
import SegmentedControl from '@/components/ui/SegmentedControl'
import EmptyState from '@/components/ui/EmptyState'
import Avatar from '@/components/ui/Avatar'
import Amount, { moneyText, shortMoney, useLyxUsd } from './Amount'
import CoinComments from '@/app/launchpad/[token]/_components/CoinComments'
import styles from './UpDownBoard.module.scss'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
// Matches HupUpDown.RoundStatus
const STATUS = { pending: 0, live: 1, settled: 2, refunding: 3 }
const TOP_BETTORS = 10
const MIN_AMOUNTS = [0, 10, 100, 1_000, 10_000]
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })

/** A wallet as Hup shows it: avatar and name, linking to the profile, with a "You" tag. */
function Bettor({ account, viewer }) {
  const { profile } = useProfile(account)
  const isYou = Boolean(viewer && isAddressEqual(account, viewer))
  return (
    <Link href={`/${account}`} className={styles.updown__bettor}>
      <Avatar src={profile?.profileImage} size={28} alt="" />
      <span className={styles.updown__bettorName}>{profile?.username || profile?.name || `${account.slice(0, 6)}…${account.slice(-4)}`}</span>
      {isYou && <span className={styles.updown__you}>You</span>}
    </Link>
  )
}

/** The market's own comments, the same thread model and sign-in as a launchpad coin's. */
function CommentsPanel({ marketId }) {
  return <CoinComments url={`/api/v1/updown/${marketId}/comments`} variant="market" />
}

/** "2m ago", from seconds of difference. */
const agoOf = (seconds) => {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return relative.format(-s, 'second')
  if (s < 3600) return relative.format(-Math.floor(s / 60), 'minute')
  return relative.format(-Math.floor(s / 3600), 'hour')
}

/** Every bet on the coin, newest first, filterable by size, each linked to its transaction. */
function ActivityPanel({ bets, duration, viewer, now, explorerUrl }) {
  const [minimum, setMinimum] = useState(0)
  const minimumWei = parseEther(String(minimum))
  const rows = bets.filter((bet) => bet.amount >= minimumWei)

  return (
    <div className={styles.updown__activity}>
      <div className={styles.updown__activityHead}>
        <NativePopover
          placement="bottom-start"
          className={styles.updown__pastPanel}
          trigger={
            <button type="button" className={styles.updown__pastTrigger}>
              {minimum ? `Min ${minimum.toLocaleString()} LYX` : 'Min amount'} ▾
            </button>
          }
        >
          {({ close }) => (
            <ul className={styles.updown__pastList}>
              {MIN_AMOUNTS.map((value) => (
                <li key={value}>
                  <button
                    type="button"
                    className={clsx(styles.updown__pastItem, minimum === value && styles['updown__pastItem--active'])}
                    onClick={() => {
                      setMinimum(value)
                      close()
                    }}
                  >
                    {value ? `${value.toLocaleString()} LYX` : 'None'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </NativePopover>
        <span className={styles.updown__livePill}>Live</span>
      </div>

      {rows.length ? (
        <ul className={styles.updown__bets}>
          {rows.map((bet) => (
            <li key={bet.key} className={clsx(styles.updown__bet, styles['updown__bet--activity'])}>
              <span className={styles.updown__activityLine}>
                <Bettor account={bet.account} viewer={viewer} />
                <span>
                  bet{' '}
                  <strong className={clsx(styles.updown__betSide, bet.up ? styles['updown__betSide--up'] : styles['updown__betSide--down'])}>
                    <Amount wei={bet.amount} /> on {bet.up ? 'Up' : 'Down'}
                  </strong>
                  <span className={styles.updown__muted}> · {clock.format(bet.epoch * duration * 1000)} round</span>
                </span>
              </span>
              <span className={styles.updown__muted}>{now ? agoOf((now - bet.at) / 1000) : ''}</span>
              {explorerUrl ? (
                <a className={styles.updown__txLink} href={`${explorerUrl}/tx/${bet.txHash}`} target="_blank" rel="noopener noreferrer" aria-label="View transaction">
                  <ArrowSquareOutIcon size={16} />
                </a>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState size="sm">{bets.length ? 'No bets that size in the last few hours.' : 'No bets in the last few hours.'}</EmptyState>
      )}
    </div>
  )
}

/** The biggest stakes on the coin across the rounds in view. */
function TopPanel({ bets, viewer }) {
  const top = useMemo(() => {
    const totals = new Map()
    for (const bet of bets) {
      const key = bet.account.toLowerCase()
      const row = totals.get(key) || { account: bet.account, staked: 0n, rounds: new Set() }
      row.staked += bet.amount
      row.rounds.add(bet.epoch)
      totals.set(key, row)
    }
    return [...totals.values()].sort((a, b) => (b.staked > a.staked ? 1 : b.staked < a.staked ? -1 : 0)).slice(0, TOP_BETTORS)
  }, [bets])
  if (!top.length) return <EmptyState size="sm">No bettors in the last few hours.</EmptyState>
  return (
    <ol className={styles.updown__bets}>
      {top.map((row, index) => (
        <li key={row.account} className={styles.updown__bet}>
          <span className={styles.updown__rankRow}>
            <span className={styles.updown__rank}>{index + 1}</span>
            <Bettor account={row.account} viewer={viewer} />
          </span>
          <span className={styles.updown__muted}>
            {row.rounds.size} round{row.rounds.size === 1 ? '' : 's'}
          </span>
          <Amount wei={row.staked} stack className={styles.updown__betAmount} />
        </li>
      ))}
    </ol>
  )
}

/** One column of positions: the wallets on a side, biggest stake first, with their PnL. */
function SideColumn({ title, isUp, entries, round, viewer }) {
  const price = useLyxUsd()
  const status = Number(round.status)
  const pot = round.upPool + round.downPool
  const distributable = pot - (pot * round.feeBps) / 10_000n
  const sidePool = isUp ? round.upPool : round.downPool
  const otherPool = isUp ? round.downPool : round.upPool
  const upWon = round.closePrice >= round.openPrice

  const pnlOf = (stake) => {
    if (status === STATUS.refunding) return { text: 'Refund', tone: 'void' }
    if (status === STATUS.settled) {
      const won = isUp === upWon
      if (!won) return { wei: stake, sign: '−', tone: 'down' }
      return { wei: (stake * distributable) / sidePool - stake, sign: '+', tone: 'up' }
    }
    // Still open or running: what it makes if this side wins, nothing to show while the other is empty
    if (otherPool === 0n) return { text: '—', tone: 'void' }
    return { wei: (stake * distributable) / sidePool - stake, sign: '+', tone: 'void', note: `if ${title} wins` }
  }

  return (
    <div className={styles.updown__posColumn}>
      <div className={styles.updown__posHead}>
        <span className={clsx(styles.updown__betSide, isUp ? styles['updown__betSide--up'] : styles['updown__betSide--down'])}>{title}</span>
        <span className={styles.updown__muted}>{shortMoney(sidePool, price)} · PnL</span>
      </div>
      {entries.length ? (
        <ul className={styles.updown__bets}>
          {entries.map((entry) => {
            const pnl = pnlOf(entry.stake)
            return (
              <li key={entry.account} className={clsx(styles.updown__bet, styles['updown__bet--position'])}>
                <span className={styles.updown__posWho}>
                  <Bettor account={entry.account} viewer={viewer} />
                  <span className={styles.updown__muted}>{shortMoney(entry.stake, price)}</span>
                </span>
                <span className={clsx(styles.updown__betAmount, styles[`updown__pnl--${pnl.tone}`])}>
                  {pnl.wei === undefined ? pnl.text : <Amount wei={pnl.wei} sign={pnl.sign} stack />}
                  {pnl.note && <small className={styles.updown__pnlNote}>{pnl.note}</small>}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className={styles.updown__muted}>No one on {title} yet.</p>
      )}
    </div>
  )
}

/** Everyone's positions in one round, Up beside Down, from the bet events. */
function PositionsPanel({ bets, rounds, viewer }) {
  const [pick, setPick] = useState(rounds[0]?.key)
  const choice = rounds.find((item) => item.key === pick) || rounds[0]

  const sides = useMemo(() => {
    const totals = { up: new Map(), down: new Map() }
    for (const bet of bets) {
      if (!choice || bet.epoch !== choice.epoch) continue
      const map = bet.up ? totals.up : totals.down
      const key = bet.account.toLowerCase()
      const row = map.get(key) || { account: bet.account, stake: 0n }
      row.stake += bet.amount
      map.set(key, row)
    }
    const sorted = (map) => [...map.values()].sort((a, b) => (b.stake > a.stake ? 1 : b.stake < a.stake ? -1 : 0))
    return { up: sorted(totals.up), down: sorted(totals.down) }
  }, [bets, choice])

  if (!choice?.round) return <EmptyState size="sm">Loading the round…</EmptyState>

  return (
    <div className={styles.updown__positions}>
      {rounds.length > 1 && (
        <SegmentedControl
          label="Which round"
          size="sm"
          options={rounds.map((item) => ({ value: item.key, label: item.label }))}
          value={choice.key}
          onChange={setPick}
        />
      )}
      <div className={styles.updown__posGrid}>
        <SideColumn title="Up" isUp entries={sides.up} round={choice.round} viewer={viewer} />
        <SideColumn title="Down" isUp={false} entries={sides.down} round={choice.round} viewer={viewer} />
      </div>
    </div>
  )
}

/** The viewer's own bets with each round's outcome and what it paid. */
function MyBetsPanel({ contract, chainId, marketId, duration, epochs, viewer }) {
  const price = useLyxUsd()
  const recent = useMemo(() => [...(epochs || [])].reverse().slice(0, 20), [epochs])
  const { data } = useReadContracts({
    contracts: recent.flatMap((epoch) => [
      { address: contract, abi: updownAbi, functionName: 'getRound', args: [BigInt(marketId), epoch], chainId },
      { address: contract, abi: updownAbi, functionName: 'getPosition', args: [BigInt(marketId), epoch, viewer], chainId },
    ]),
    query: { enabled: Boolean(viewer && recent.length), refetchInterval: 8_000 },
  })

  if (!viewer) return <EmptyState size="sm">Connect a wallet to see your bets.</EmptyState>
  if (!recent.length) return <EmptyState size="sm">You haven&apos;t bet on this market yet.</EmptyState>

  return (
    <ul className={styles.updown__bets}>
      {recent.map((epoch, index) => {
        const round = data?.[index * 2]?.result
        const position = data?.[index * 2 + 1]?.result
        if (!round || !position) return null
        const stake = position.up + position.down
        const status = Number(round.status)
        const pot = round.upPool + round.downPool
        let outcome
        if (status === STATUS.refunding) {
          outcome = { text: `Refund ${moneyText(stake, price)}`, tone: 'void' }
        } else if (status === STATUS.settled) {
          const upWon = round.closePrice >= round.openPrice
          const winning = upWon ? position.up : position.down
          const winPool = upWon ? round.upPool : round.downPool
          const paid = winning > 0n ? (winning * (pot - (pot * round.feeBps) / 10_000n)) / winPool : 0n
          outcome = paid > 0n ? { text: `Won ${moneyText(paid, price)}`, tone: 'up' } : { text: `Lost ${moneyText(stake, price)}`, tone: 'down' }
        } else {
          outcome = { text: status === STATUS.pending ? 'Not started' : 'Live', tone: 'void' }
        }
        return (
          <li key={String(epoch)} className={styles.updown__bet}>
            <span>
              {clock.format(Number(epoch) * duration * 1000)}
              <span className={styles.updown__muted}>
                {' '}
                · {position.up > 0n ? `${shortMoney(position.up, price)} Up` : ''}
                {position.up > 0n && position.down > 0n ? ' + ' : ''}
                {position.down > 0n ? `${shortMoney(position.down, price)} Down` : ''}
              </span>
            </span>
            <span className={clsx(styles.updown__betSide, styles[`updown__betSide--${outcome.tone}`])}>{outcome.text}</span>
            <span className={styles.updown__muted}>{position.claimed ? 'Claimed' : outcome.tone === 'up' || status === STATUS.refunding ? 'To claim' : ''}</span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Under the chart, like an exchange market page: the coin's comments, the top bettors, everyone's
 * positions in a round, the bet activity, and your own bets.
 * @param {Object} props
 * @param {Array<{ key: string, label: string, epoch: number, round: Object }>} props.rounds The
 *   rounds Positions can show: the open past round, or the live and next ones.
 */
export default function MarketTabs({ contract, chainId, market, bets, myEpochs, viewer, rounds, now, explorerUrl }) {
  const [tab, setTab] = useState('positions')

  return (
    <section className={styles.updown__card} aria-label="Market details">
      <SegmentedControl
        label="Market details"
        as="tabs"
        size="sm"
        options={[
          { value: 'comments', label: 'Comments' },
          { value: 'top', label: 'Top bettors' },
          { value: 'positions', label: 'Positions' },
          { value: 'activity', label: `Activity${bets.length ? ` (${bets.length})` : ''}` },
          { value: 'mine', label: 'My bets' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'comments' && <CommentsPanel key={market.id} marketId={market.id} />}
      {tab === 'top' && <TopPanel bets={bets} viewer={viewer} />}
      {/* Keyed by the round set, so opening another round starts on its first choice */}
      {tab === 'positions' && <PositionsPanel key={rounds.map((item) => item.epoch).join('-')} bets={bets} rounds={rounds} viewer={viewer} />}
      {tab === 'activity' && <ActivityPanel bets={bets} duration={market.duration} viewer={viewer} now={now} explorerUrl={explorerUrl} />}
      {tab === 'mine' && <MyBetsPanel contract={contract} chainId={chainId} marketId={market.id} duration={market.duration} epochs={myEpochs} viewer={viewer} />}
    </section>
  )
}
