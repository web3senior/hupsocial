'use client'

/**
 * @file components/island/DigHud.jsx
 * @description Treasure digging on screen: your digs, shovel and coins; the Dig button when you stand
 * at a sparkle (a dig takes as long as your shovel needs, timed on the server: 8 s wooden, 4 s iron,
 * instant golden or diamond); what you found; the Treasure dialog (shovel upgrades, dig packs, your
 * finds, your dig history); the trading post when you're at Trader Pete's stall; and the
 * leaderboard (open to everyone): this week’s top hunters, who dug in each 12-hour round, and every
 * jackpot season with its winner and the transfer that paid them. Digging
 * is useIslandDig's; dig packs and shovels are paid like the islands (lib/islandClient's buyIsland).
 */

import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { lukso } from 'wagmi/chains'
import { useConfig, useConnection } from 'wagmi'
import { InfoIcon, ShovelIcon, StorefrontIcon, TrophyIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import NativePopover from '@/components/ui/NativePopover'
import Profile from '@/components/Profile'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, declined, islandError } from '@/lib/islandClient'
import { sameAddress } from '@/lib/address'
import { BURIED_GUIDE, CHEST_SPOT, DAILY_DIG_CAP, DIG_PERIOD_HOURS, FINDS, FREE_DIGS, GOLDEN_PIECE_CHANCE, GOLDEN_PIECES, JACKPOT_SPOT, SHOVELS, SHOVEL_PACKS, TRADES, TREASURE_KIT, WEEKLY_PRIZES, nextDigPeriodAt, weekEndsAt } from '@/config/islandDig'
import { PLOT_TIERS } from '@/config/islandPlots'
import DigHistory from './DigHistory'
import DigRounds from './DigRounds'
import DigSeasons from './DigSeasons'
import styles from './DigHud.module.scss'

const HOWTO_KEY = 'hup:island-howto'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const count = new Intl.NumberFormat('en', { notation: 'compact' })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const REVEAL_MS = 4200

// The Treasure dialog's tabs; the season's shows only while there is one
const CHEST_TABS = [
  { id: 'guide', label: 'Buried' },
  { id: 'finds', label: 'My finds' },
  { id: 'shovels', label: 'Shovels' },
  { id: 'digs', label: 'Digs' },
  { id: 'history', label: 'History' },
  { id: 'season', label: '🏴‍☠️ Jackpot' },
]

// The leaderboard's tabs: the week's points, who dug in each round, and every jackpot season (all open to everyone)
const BOARD_TABS = [
  { id: 'week', label: 'This week' },
  { id: 'rounds', label: 'Rounds' },
  { id: 'seasons', label: 'Seasons' },
]

/** "in 3 days" / "in 5 hours" until a time. */
const until = (ms) => {
  const hours = Math.max(1, Math.round((ms - Date.now()) / 3_600_000))
  return hours >= 36 ? relative.format(Math.round(hours / 24), 'day') : relative.format(hours, 'hour')
}

const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })

/** "5h 12m" from `now` until `at` (ms). */
const timeUntil = (now, at) => {
  if (!now) return '…'
  const minutes = Math.max(1, Math.ceil((at - now) / 60000))
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
}

/** The next UTC midnight (ms), when the daily dig cap resets. */
const nextMidnightUtc = (now) => {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

/** The four kinds of X in the sand, for How to play; colours match DigSpots' marks. */
const X_MARKS = [
  { kind: 'public', name: 'Gold', text: `New spots every ${DIG_PERIOD_HOURS} hours, seen by everyone. Each is dug once, by whoever gets there first.` },
  { kind: 'private', name: 'Pink', text: `Your private spots: two every ${DIG_PERIOD_HOURS} hours on each island you own. Only you see and dig them, with double legendary luck.` },
  { kind: 'chest', name: 'Big red', text: 'The hidden chest your treasure map leads to: 500 coins and a legendary, and it costs no dig.' },
  { kind: 'jackpot', name: 'Giant golden', text: 'The season’s LYX jackpot chest, shown once you hold all four golden pieces. First to dig it up wins.' },
]

const prizeText = (prize) => `${prize.digs} digs${prize.shovel ? ` + ${SHOVELS[prize.shovel].name}` : ''}`

/**
 * @param {ReturnType<typeof import('./useIslandDig').default>} props.digging
 * @param {number|null} props.near the spot within reach you can dig, if any
 * @param {boolean} props.atTrader whether you're standing at the trader's stall
 * @param {boolean} props.active false while a panel (or the map) has the screen
 */
export default function DigHud({ ref, digging, near, atTrader, active, statusSlot = null }) {
  const config = useConfig()
  const { address, chain } = useConnection()
  const { me, season, board, signedIn, signIn, startDig, finishDig, trade, refresh } = digging
  const [dig, setDig] = useState(null)
  const [found, setFound] = useState(null)
  const [busy, setBusy] = useState(null)
  const [tab, setTab] = useState('guide')
  // A clock for "new digs in 5h 12m", ticking every half minute
  const [clock, setClock] = useState(0)
  useEffect(() => {
    const tick = () => setClock(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 30_000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [])
  const treasure = useRef(null)
  const trading = useRef(null)
  const leaderboard = useRef(null)
  const [boardTab, setBoardTab] = useState('week')
  // A found season's pill opens the leaderboard on every season's prize, winner and payment
  const openSeasons = () => {
    setBoardTab('seasons')
    leaderboard.current?.open()
  }
  const howto = useRef(null)
  const timer = useRef(null)
  // How to play opens from the page's ⋯ menu, so it needn't be a button in the crowded top row
  useImperativeHandle(ref, () => ({ howTo: () => howto.current?.open() }), [])

  const shovel = SHOVELS[me?.level ?? 0]
  // A dig in progress belongs to the spot it started at: walking away abandons it
  const running = dig && dig.spot === near ? dig : null
  const canDig = active && near !== null && !running

  const finish = async (spot) => {
    try {
      const result = await finishDig(spot)
      setFound({ ...result.loot, at: Date.now() })
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
    } finally {
      setDig(null)
    }
  }

  const begin = async () => {
    if (!canDig) return
    if (!address) return openConnect()
    const spot = near
    setDig({ spot, ms: 0, starting: true })
    try {
      const { ms } = await startDig(spot)
      setDig({ spot, ms })
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => finish(spot), ms)
    } catch (error) {
      setDig(null)
      if (error.status === 402) treasure.current?.open()
      else if (!declined(error)) toast(islandError(error), 'error')
    }
  }

  // Walking away from a dig stops it (finishing it would only be refused for the wrong spot)
  useEffect(() => {
    if (dig && dig.spot !== near) window.clearTimeout(timer.current)
  }, [dig, near])

  // Press E to dig, like the button
  useEffect(() => {
    if (!canDig) return undefined
    const down = (event) => {
      if (event.code !== 'KeyE' || event.repeat || event.target.closest?.('input, textarea')) return
      begin()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  })

  // The guide opens by itself on a first visit, once per browser
  useEffect(() => {
    try {
      if (window.localStorage.getItem(HOWTO_KEY)) return undefined
    } catch {
      return undefined
    }
    // Marked as seen only once it really opens (an effect that runs twice mustn't skip it)
    const open = window.setTimeout(() => {
      howto.current?.open()
      try {
        window.localStorage.setItem(HOWTO_KEY, '1')
      } catch {}
    }, 1500)
    return () => window.clearTimeout(open)
  }, [])

  // The find shows for a few seconds
  useEffect(() => {
    if (!found) return undefined
    const hide = window.setTimeout(() => setFound(null), REVEAL_MS)
    return () => window.clearTimeout(hide)
  }, [found])

  const pay = async (kind, id, label) => {
    if (!address) return openConnect()
    try {
      const paidChain = config.chains.find((item) => item.id === chain?.id && !item.testnet) ? chain.id : lukso.id
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: paidChain, kind, items: [id], onStep: (step) => setBusy({ id, step }) })
      toast(result ? `${label}: yours. Happy digging!` : 'Payment sent. It will arrive shortly.', result ? 'success' : 'info')
      refresh()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const doTrade = async (entry, item) => {
    setBusy({ id: entry.id + (item || ''), step: 'Trading…' })
    try {
      await trade(entry.id, item)
      toast(entry.id === 'chest-map' ? 'A treasure map! Look for the red beam on a mini island.' : 'Done! Pleasure doing business.', 'success')
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const finds = me?.finds ?? {}
  // What you can still dig: your free and bought digs, but never past today's cap
  const cap = me?.cap ?? DAILY_DIG_CAP
  const capLeft = me ? Math.max(0, cap - (me.dugToday ?? 0)) : null
  const capped = capLeft === 0
  const digsLeft = me ? Math.min(me.free + me.shovels, capLeft) : null
  const outOfDigs = digsLeft === 0
  const allDug = digging.spots.length > 0 && digging.spots.every((spot) => spot.dug)
  // Free digs and spots come every DIG_PERIOD_HOURS; the cap resets at midnight UTC
  const nextIn = timeUntil(clock, capped ? nextMidnightUtc(clock || 0) : nextDigPeriodAt(clock || 0))
  // What the "next" pill says, short, and what its popover explains
  const nextNote = capped
    ? { emoji: '⛏️', short: 'Daily limit', title: 'Daily limit reached', text: `You’ve dug ${cap} times today, the most anyone can, so no one can empty the island alone. It resets at midnight UTC.`, when: 'More digs in' }
    : outOfDigs
      ? { emoji: '⛏️', short: 'Out of digs', title: 'You’re out of digs', text: `You get ${me?.daily ?? FREE_DIGS} free digs every ${DIG_PERIOD_HOURS} hours. Dig packs give you more right away.`, when: 'Free digs and new spots in' }
      : { emoji: '✨', short: 'Next spots', title: 'This round’s spots are all dug', text: `Every gold X on the island has been dug up. Fresh spots appear every ${DIG_PERIOD_HOURS} hours, first come, first served.`, when: 'New spots in' }
  const canAfford = (entry) => {
    if (!me) return false
    if (entry.give.coins) return me.coins >= entry.give.coins
    if (entry.give.legendary) return TREASURE_KIT.some((item) => finds[item.id])
    return Object.entries(entry.give).every(([id, quantity]) => (finds[id] || 0) >= quantity)
  }
  const openTrading = () => {
    if (!address) return openConnect()
    if (signedIn) return trading.current?.open()
    signIn()
      .then(() => trading.current?.open())
      .catch((error) => !declined(error) && toast(islandError(error), 'error'))
  }
  const legendaryFound = Boolean(found?.jackpot || found?.goldenPiece) || found?.finds.some((id) => FINDS[id].rarity === 'legendary')
  const rareFound = found?.finds.some((id) => FINDS[id].rarity === 'rare')

  // The status pills go into the page's top row when it offers a slot, beside the view bar
  const inTopRow = (node) => (statusSlot ? createPortal(node, statusSlot) : node)

  return (
    <>
      {/* The season's jackpot, your digs, shovel and coins, the guide and leaderboard, and when more
          digs come; or what to do to start. In the page's top row (statusSlot) when it gives one */}
      {inTopRow(
      <div className={clsx(styles.status, statusSlot && styles['status--top'])}>
        {/* The season's LYX jackpot: your golden jackpot pieces, and who found it until they're paid
            (then it lives on in the leaderboard's Seasons tab) */}
        {season && (season.active || (season.winner && !season.paid)) && (
          <button type="button" className={clsx(styles.season, season.winner && styles['season--won'])} onClick={season.winner ? openSeasons : () => treasure.current?.open()} title={season.active && !season.winner ? `Season jackpot · ends ${until(season.endsAt)}${season.progress ? ` · ${count.format(season.progress.found)} found` : ''}` : 'Season jackpot: see every season'}>
            <span className={styles.season__pot}>
              🏴‍☠️ {lyx.format(season.jackpotLyx)} LYX
              {season.active && season.potShare > 0 ? ' ↑' : ''}
            </span>
            {season.winner ? (
              <span className={styles.season__winner}>
                Found by <Profile creator={season.winner} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
              </span>
            ) : (
              <span className={styles.season__pieces} aria-label={`${season.pieces.length} of 4 golden jackpot pieces`}>
                {GOLDEN_PIECES.map((piece) => (
                  <span key={piece.id} className={clsx(styles.season__piece, season.pieces.includes(piece.id) && styles['season__piece--found'])} title={piece.name} />
                ))}
                {season.chest && <span className={styles.season__left}>Follow the golden beam!</span>}
              </span>
            )}
          </button>
        )}
        <div className={styles.status__row}>
          {!address ? (
            <button type="button" className={styles.status__cta} onClick={openConnect}>
              <ShovelIcon size={15} weight="bold" aria-hidden="true" /> Connect to dig for treasure
            </button>
          ) : !signedIn ? (
            <button type="button" className={styles.status__cta} onClick={() => signIn().catch((error) => !declined(error) && toast(islandError(error), 'error'))}>
              <ShovelIcon size={15} weight="bold" aria-hidden="true" /> Sign in to dig for treasure
            </button>
          ) : (
            <button type="button" className={styles.status__open} onClick={() => treasure.current?.open()} aria-label="Treasure: your shovel, digs and finds">
              <span title={shovel.name}>{shovel.emoji}</span>
              <span title="Digs left today">
                <ShovelIcon size={15} weight="bold" aria-hidden="true" /> {digsLeft ?? '…'}
              </span>
              <span title="Coins">🪙 {me ? count.format(me.coins) : '…'}</span>
            </button>
          )}
          <button type="button" className={styles.status__board} onClick={() => leaderboard.current?.open()} aria-label="Weekly treasure leaderboard" title="Leaderboard">
            <TrophyIcon size={16} weight="fill" aria-hidden="true" />
            {board?.me?.rank ? <span>#{board.me.rank}</span> : null}
          </button>
        </div>
        {/* Out of digs, at today's cap, or every spot dug: a short pill with when the next come
            (digs and spots every DIG_PERIOD_HOURS, the cap at midnight UTC); tapping it explains */}
        {me && (outOfDigs || allDug) && (
          <NativePopover
            placement="bottom-start"
            className={styles.next}
            trigger={
              <button type="button" className={styles.status__next} aria-label={`${nextNote.title}. ${nextNote.when} ${nextIn}. More info`}>
                <span aria-hidden="true">{nextNote.emoji}</span>
                <span className={styles['status__next-label']}>{nextNote.short}</span>
                <strong>{nextIn}</strong>
                <InfoIcon size={14} weight="bold" aria-hidden="true" />
              </button>
            }
          >
            {({ close }) => (
              <div className={styles.next__body} role="status">
                <strong className={styles.next__title}>
                  {nextNote.emoji} {nextNote.title}
                </strong>
                <p>{nextNote.text}</p>
                <p className={styles.next__when}>
                  {nextNote.when} <strong>{nextIn}</strong>
                </p>
                {season?.winner ? (
                  <p className={styles.next__season}>🏴‍☠️ This season’s {lyx.format(season.jackpotLyx)} LYX jackpot has been found. A new season brings a new one.</p>
                ) : season?.active ? (
                  <p className={styles.next__season}>🏴‍☠️ The LYX jackpot is separate: any dig can turn up one of its four golden pieces.</p>
                ) : null}
                {outOfDigs && !capped && (
                  <button type="button" className={styles.next__more} onClick={() => { close(); setTab('digs'); treasure.current?.open() }}>
                    Get more digs
                  </button>
                )}
              </div>
            )}
          </NativePopover>
        )}
      </div>,
      )}

      {/* At Trader Pete's stall */}
      {active && atTrader && !canDig && !running && (
        <button type="button" className={styles.trade} onClick={openTrading}>
          <StorefrontIcon size={20} weight="fill" aria-hidden="true" />
          Trade with Pete
        </button>
      )}

      {/* The Dig button, at a sparkle; a ring fills while the dig takes its time */}
      {canDig || running ? (
        <button
          type="button"
          className={clsx(styles.dig, running && !running.starting && styles['dig--running'], near === CHEST_SPOT && styles['dig--chest'], near === JACKPOT_SPOT && styles['dig--jackpot'])}
          style={{ '--dig-time': `${running?.ms || 0}ms` }}
          onClick={begin}
          disabled={Boolean(running)}
        >
          <span className={styles.dig__ring} aria-hidden="true" />
          {running ? <Spinner size={20} label="Digging" /> : <ShovelIcon size={26} weight="fill" aria-hidden="true" />}
          <span className={styles.dig__label}>{running ? 'Digging…' : near === JACKPOT_SPOT ? 'Dig the jackpot' : near === CHEST_SPOT ? 'Dig the chest' : `Dig${shovel.digMs ? ` · ${shovel.digMs / 1000}s` : ''}`}</span>
        </button>
      ) : null}

      {/* What came up */}
      <div className={styles.found} role="status">
        {found && (
          <Rise key={found.at} className={clsx(styles.found__card, legendaryFound ? styles['found__card--legendary'] : rareFound && styles['found__card--rare'])}>
            <span className={styles.found__emoji} aria-hidden="true">{found.jackpot ? '👑' : found.goldenPiece ? '🧭' : found.chest ? '🏴‍☠️' : found.finds[0] ? FINDS[found.finds[0]].emoji : '🪙'}</span>
            <span className={styles.found__text}>
              <strong>
                {found.jackpot
                  ? `You found the ${lyx.format(found.jackpot)} LYX jackpot!`
                  : found.chest
                    ? 'The hidden chest!'
                    : [found.goldenPiece ? `Golden jackpot piece (${found.goldenCount}/4)` : null, found.coins ? `+${found.coins} coins` : null, ...found.finds.map((id) => FINDS[id].name)].filter(Boolean).join(' · ')}
              </strong>
              <span>
                +{found.points} points
                {found.jackpot ? ' · Hup will send your LYX shortly.' : found.goldenPiece ? (found.goldenCount === 4 ? ' · All four! Follow the golden beam.' : ' · Collect all four for the jackpot.') : found.finds.some((id) => FINDS[id].rarity === 'legendary') ? ' · Legendary! Place it on your island.' : ''}
              </span>
            </span>
          </Rise>
        )}
      </div>

      {/* Treasure: your counts up top, then tabs for finds, shovels, digs and the season */}
      <NativeDialog ref={treasure} className={clsx(styles.chest, styles['chest--tabbed'])} lightDismiss aria-label="Treasure">
        <div className={styles.chest__top}>
          <header className={styles.chest__head}>
            <h2>Treasure</h2>
            <button type="button" className={styles.chest__close} onClick={() => treasure.current?.close()} aria-label="Close">
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </header>
          <div className={styles.chest__counts}>
            <div>
              <strong>
                {me ? me.free : '–'}
                {me && <small>/{me.daily}</small>}
              </strong>
              <span>free digs today</span>
            </div>
            <div>
              <strong>{me ? me.shovels : '–'}</strong>
              <span>bought digs</span>
            </div>
            <div>
              <strong>{me ? count.format(me.coins) : '–'}</strong>
              <span>coins</span>
            </div>
          </div>
          <div className={styles.chest__tabs} role="tablist" aria-label="Treasure">
            {CHEST_TABS.filter((entry) => entry.id !== 'season' || season).map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                className={clsx(styles.chest__tab, tab === entry.id && styles['chest__tab--on'])}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.chest__body} role="tabpanel">
          {tab === 'guide' && (
            <>
              <p className={styles.chest__hint}>Every gold X hides one of these. A better shovel makes the rare ones likelier.</p>
              <ul className={styles.chest__guide}>
                {BURIED_GUIDE.map((entry) => (
                  <li key={entry.name} className={styles['chest__guide-row']}>
                    <span className={styles['chest__guide-emoji']} aria-hidden="true">{entry.emoji}</span>
                    <span className={styles['chest__guide-info']}>
                      <strong>
                        {entry.name} <em>{entry.chance}</em>
                      </strong>
                      <span>{entry.note}</span>
                    </span>
                    <span className={styles['chest__guide-points']}>{entry.points}</span>
                  </li>
                ))}
              </ul>
              <div className={styles.chest__jackpot}>
                <strong>🧭 Golden jackpot pieces · only during a season</strong>
                <span>
                  While a LYX jackpot season runs, every dig has a {Math.round(GOLDEN_PIECE_CHANCE * 100)}% chance of a golden jackpot piece (North, East, South or West), one per player a day at most. Collect all four and a golden beam appears over the island where the jackpot chest is buried. The first to dig it up wins all the LYX.
                </span>
              </div>
            </>
          )}
          {tab === 'finds' && (
            <>
              <ul className={styles.chest__finds}>
                {Object.values(FINDS).map((find) => (
                  <li key={find.id} className={clsx(styles.chest__find, !finds[find.id] && styles['chest__find--none'], styles[`chest__find--${find.rarity}`])}>
                    <span className={styles['chest__find-emoji']} aria-hidden="true">{find.emoji}</span>
                    <span className={styles['chest__find-name']}>{find.name}</span>
                    <span className={styles['chest__find-count']}>×{finds[find.id] ?? 0}</span>
                  </li>
                ))}
              </ul>
              <p className={styles.chest__hint}>Trade finds with Trader Pete at his stall by the pier. Legendary finds can stand on your island (Decorate).</p>
            </>
          )}
          {tab === 'shovels' && (
            <>
              <ul className={styles.chest__shovels}>
                {SHOVELS.map((item) => {
                  const owned = (me?.level ?? 0) >= item.level
                  const tradeEntry = TRADES.find((entry) => entry.shovel === item.level)
                  return (
                    <li key={item.id} className={clsx(styles.chest__shovel, owned && styles['chest__shovel--owned'])}>
                      <span className={styles['chest__shovel-emoji']} aria-hidden="true">{item.emoji}</span>
                      <span className={styles['chest__shovel-info']}>
                        <strong>{item.name}</strong>
                        <span>
                          {item.digMs ? `${item.digMs / 1000}s a dig` : 'Instant digs'}
                          {item.legendary > 1 ? ` · ${item.legendary}× legendary` : item.rare > 1 ? ' · more rare finds' : ''}
                          {item.double ? ' · double loot' : ''}
                        </span>
                      </span>
                      {owned ? (
                        <span className={styles['chest__shovel-tag']}>{(me?.level ?? 0) === item.level ? 'Yours' : 'Owned'}</span>
                      ) : (
                        <span className={styles['chest__shovel-actions']}>
                          {tradeEntry && (
                            <button type="button" onClick={() => doTrade(tradeEntry)} disabled={Boolean(busy) || !canAfford(tradeEntry)} title={tradeEntry.label}>
                              {item.coins ? `${item.coins} 🪙` : `${item.gems} 💎`}
                            </button>
                          )}
                          {item.priceUsd && (
                            <button type="button" onClick={() => pay('upgrade', item.id, item.name)} disabled={Boolean(busy)}>
                              {busy?.id === item.id ? <Spinner size={12} label={busy.step} /> : usd.format(item.priceUsd)}
                            </button>
                          )}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
              <p className={styles.chest__hint}>Better shovels dig faster and luckier. Island owners always dig with at least an iron one.</p>
            </>
          )}
          {tab === 'digs' && (
            <>
              <p className={styles.chest__hint}>Find the gold beams, stand on the X and dig. Free digs and new spots come every {DIG_PERIOD_HOURS} hours (00:00 and 12:00 UTC), and anyone can dig up to {DAILY_DIG_CAP} spots a day, so the island never empties for long. Island owners get more free digs and private pink spots on their islands. Trader Pete also swaps coins and shells for digs.</p>
              <div className={styles.chest__packs}>
                {Object.values(SHOVEL_PACKS).map((pack) => (
                  <button key={pack.id} type="button" className={styles.chest__pack} onClick={() => pay('shovels', pack.id, pack.name)} disabled={Boolean(busy)}>
                    <span className={styles['chest__pack-name']}>
                      <ShovelIcon size={16} weight="fill" aria-hidden="true" /> {pack.name}
                    </span>
                    <span className={styles['chest__pack-price']}>
                      {busy?.id === pack.id ? (
                        <>
                          <Spinner size={12} label={busy.step} /> {busy.step}
                        </>
                      ) : (
                        usd.format(pack.priceUsd)
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === 'history' && <DigHistory address={address} me={me} nextIn={nextIn} now={clock} />}
          {tab === 'season' && season && (
            <>
              <h3 className={styles.chest__title}>
                🏴‍☠️ {season.name}: {lyx.format(season.jackpotLyx)} LYX jackpot
              </h3>
              <ul className={styles.chest__pieces}>
                {GOLDEN_PIECES.map((piece) => (
                  <li key={piece.id} className={clsx(styles.chest__piece, season.pieces.includes(piece.id) && styles['chest__piece--found'])}>
                    <span aria-hidden="true">{season.pieces.includes(piece.id) ? '🧭' : '❔'}</span>
                    {piece.name}
                  </li>
                ))}
              </ul>
              <p className={styles.chest__hint}>
                {season.winner
                  ? 'This season’s jackpot has been found. A new season is coming.'
                  : season.chest
                    ? `You hold all four! A golden beam marks the jackpot chest on island #${season.chest.plot}. First to dig it up wins.`
                    : `Every dig has a ${Math.round(GOLDEN_PIECE_CHANCE * 100)}% chance of a golden jackpot piece, one a day at most (${season.pieces.length}/4 so far). Collect all four and a golden beam shows you where the jackpot chest is buried. First to dig it up wins.${season.potShare > 0 ? ` The pot grows with every dig and shovel sold.` : ''} Ends ${until(season.endsAt)}.`}
              </p>
              {/* Everyone's progress, so the pieces can be seen turning up */}
              {season.progress && (
                <section className={styles.progress} aria-label="Season progress">
                  <h4 className={styles.progress__title}>Season so far</h4>
                  <p className={styles.progress__total}>
                    <strong>{count.format(season.progress.found)}</strong> golden {season.progress.found === 1 ? 'piece' : 'pieces'} found by <strong>{count.format(season.progress.hunters)}</strong> {season.progress.hunters === 1 ? 'hunter' : 'hunters'}
                  </p>
                  <ul className={styles.progress__levels}>
                    {season.progress.holding.map((hunters, i) => (
                      <li key={i} className={clsx(styles.progress__level, i === 3 && styles['progress__level--all'])}>
                        <span className={styles.progress__dots} aria-hidden="true">
                          {GOLDEN_PIECES.map((piece, n) => (
                            <span key={piece.id} className={clsx(styles.progress__dot, n <= i && styles['progress__dot--on'])} />
                          ))}
                        </span>
                        <span>{i === 3 ? 'Hold the map' : `Hold ${i + 1} of 4`}</span>
                        <strong>{count.format(hunters)}</strong>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </NativeDialog>

      {/* The trading post */}
      <NativeDialog ref={trading} className={styles.chest} lightDismiss aria-label="Trading post">
        <header className={styles.chest__head}>
          <h2>🏴‍☠️ Trader Pete</h2>
          <button type="button" className={styles.chest__close} onClick={() => trading.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </header>
        <p className={styles.chest__hint}>Arr, what have ye dug up? Shells, gems, maps… Pete trades fair.</p>
        <ul className={styles.chest__trades}>
          {TRADES.map((entry) => (
            <li key={entry.id} className={styles.chest__trade}>
              <span className={styles['chest__trade-info']}>
                <strong>{entry.label}</strong>
                <span>{entry.get}</span>
              </span>
              {entry.id === 'sell-legendary' ? (
                <span className={styles['chest__shovel-actions']}>
                  {TREASURE_KIT.filter((item) => finds[item.id]).map((item) => (
                    <button key={item.id} type="button" onClick={() => doTrade(entry, item.id)} disabled={Boolean(busy)} title={`Sell a ${item.name}`}>
                      {item.emoji}
                    </button>
                  ))}
                  {!TREASURE_KIT.some((item) => finds[item.id]) && <em>None yet</em>}
                </span>
              ) : (
                <button
                  type="button"
                  className={styles['chest__trade-go']}
                  onClick={() => doTrade(entry)}
                  disabled={Boolean(busy) || !canAfford(entry) || (entry.shovel !== undefined && (me?.level ?? 0) >= entry.shovel) || (entry.id === 'chest-map' && Boolean(me?.chest))}
                >
                  {busy?.id === entry.id ? <Spinner size={12} label="Trading" /> : 'Trade'}
                </button>
              )}
            </li>
          ))}
        </ul>
        {me?.chest && <p className={styles.chest__hint}>Your treasure map points to a red beam on island #{me.chest.plot}. Go dig it up!</p>}
      </NativeDialog>

      {/* The weekly leaderboard */}
      <NativeDialog ref={leaderboard} className={clsx(styles.chest, styles['chest--tabbed'])} lightDismiss aria-label="Treasure leaderboard">
        <div className={styles.chest__top}>
          <header className={styles.chest__head}>
            <h2>🏆 Treasure hunters</h2>
            <button type="button" className={styles.chest__close} onClick={() => leaderboard.current?.close()} aria-label="Close">
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </header>
          <div className={styles.chest__tabs} role="tablist" aria-label="Leaderboard">
            {BOARD_TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={boardTab === entry.id}
                className={clsx(styles.chest__tab, boardTab === entry.id && styles['chest__tab--on'])}
                onClick={() => setBoardTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.chest__body} role="tabpanel">
          {boardTab === 'rounds' ? (
            <DigRounds address={address} now={clock} />
          ) : boardTab === 'seasons' ? (
            <DigSeasons address={address} />
          ) : (
            <>
              <p className={styles.chest__hint}>This week · resets {until(weekEndsAt())}. Points: a point a coin, +20 for a rare find, +100 for a legendary, +500 for a hidden chest.</p>
              <ul className={styles.chest__prizes}>
                {WEEKLY_PRIZES.map((prize) => (
                  <li key={prize.from}>
                    <strong>{prize.from === prize.to ? `#${prize.from}` : `#${prize.from}–${prize.to}`}</strong> {prizeText(prize)}
                    {prize.from === 1 ? ' and the 👑 crown' : ''}
                  </li>
                ))}
              </ul>
              <ol className={styles.chest__board}>
                {!board?.top?.length && <li className={styles.chest__hint}>Nobody has dug this week yet. Be the first!</li>}
                {board?.top?.map((entry, index) => (
                  <li key={entry.wallet} className={clsx(styles['chest__board-row'], sameAddress(entry.wallet, address) && styles['chest__board-row--me'])}>
                    <span className={styles['chest__board-rank']}>{index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`}</span>
                    <Profile creator={entry.wallet} variant="compact" size={22} fingerprint={false} minimal badgeSize="xs" />
                    <span className={styles['chest__board-points']}>{count.format(entry.points)}</span>
                  </li>
                ))}
              </ol>
              {board?.me && <p className={styles.chest__hint}>{board.me.rank ? `You're #${board.me.rank} with ${count.format(board.me.points)} points.` : 'Dig to get on the board.'}</p>}
              {board?.champion && <p className={styles.chest__hint}>Last week&apos;s champion wears the 👑 on the island this week.</p>}
            </>
          )}
        </div>
      </NativeDialog>

      {/* How the game works */}
      <NativeDialog ref={howto} className={clsx(styles.chest, styles['chest--tabbed'])} lightDismiss aria-label="How to play">
        <div className={styles.chest__top}>
          <header className={styles.chest__head}>
            <h2>🏝️ How Hup Island works</h2>
            <button type="button" className={styles.chest__close} onClick={() => howto.current?.close()} aria-label="Close">
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </header>
        </div>
        <div className={styles.chest__body}>
          <ol className={styles.howto}>
            <li>
              <span aria-hidden="true">🚶</span>
              <div>
                <strong>Walk the island</strong>
                <p>Use WASD or the arrow keys (or the pad on your phone). Switch to Map to see everything, and tap anywhere to go there. Everyone online is here with you.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">✨</span>
              <div>
                <strong>Find the X marks</strong>
                <p>Beams of light mark buried treasure. Stand on an X and press Dig (or E). The colour tells you whose it is:</p>
                <dl className={styles.marks}>
                  {X_MARKS.map((mark) => (
                    <div key={mark.kind} className={styles.marks__row}>
                      <dt>
                        <span className={clsx(styles.marks__x, styles[`marks__x--${mark.kind}`])} aria-hidden="true">✕</span>
                        {mark.name}
                      </dt>
                      <dd>{mark.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </li>
            <li>
              <span aria-hidden="true">⛏️</span>
              <div>
                <strong>Digs and shovels</strong>
                <p>You get {FREE_DIGS} free digs every {DIG_PERIOD_HOURS} hours (at 00:00 and 12:00 UTC), and new X spots come at the same times. Anyone can dig up to {DAILY_DIG_CAP} spots a day, free and bought digs together, so no one can empty the island; bought digs past that keep for the next day. Get more with dig packs, or trade coins and shells for them. A better shovel digs faster and finds rarer things: wooden takes 8 seconds, iron 4, golden and diamond are instant.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">🎁</span>
              <div>
                <strong>What you find</strong>
                <p>Coins, seashells, gems, treasure map pieces and, rarely, legendary decor. See the odds in Treasure → Buried.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">🏴‍☠️</span>
              <div>
                <strong>Trader Pete</strong>
                <p>His stall is by the pier. Swap shells and coins for digs, coins and gems for better shovels, 4 map pieces for a map to a hidden chest (500 coins and a legendary), or sell a legendary for coins.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">🏆</span>
              <div>
                <strong>Weekly leaderboard</strong>
                <p>Every coin is a point, rare finds and chests earn bonus points. Each Monday the top 10 win digs, and #1 gets the Diamond shovel and wears the crown on the island for a week.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">💰</span>
              <div>
                <strong>The LYX jackpot</strong>
                <p>During a season, any dig can turn up a golden jackpot piece, one a day at most. Collect all four (North, East, South, West) and a golden beam shows you where the jackpot chest is buried. The first to dig it up wins all the LYX, and the pot grows with every dig and shovel sold.</p>
              </div>
            </li>
            <li>
              <span aria-hidden="true">🏝️</span>
              <div>
                <strong>Own a mini island</strong>
                <p>
                  The islands round the main one start at {usd.format(Math.min(...Object.values(PLOT_TIERS).map((tier) => tier.priceUsd)))} (the far Reef islands cost less than the inner Lagoon ones). Buy one, then decorate it, name it, give it a sound, and dig better: more free digs every {DIG_PERIOD_HOURS} hours, a free iron shovel, and two private spots on your island every {DIG_PERIOD_HOURS} hours with double legendary luck.
                </p>
              </div>
            </li>
          </ol>
          <button type="button" className={styles.howto__go} onClick={() => howto.current?.close()}>
            Let&apos;s dig!
          </button>
        </div>
      </NativeDialog>
    </>
  )
}
