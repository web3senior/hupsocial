'use client'

/**
 * @file components/island/FishHud.jsx
 * @description Fishing on screen (config/islandFish.js, useIslandFish):
 *   - the Fish button (or F) where you can fish: on the pier's outer half, by the waterfall pool, at
 *     the swamp, or anywhere in a rowboat;
 *   - the cast: the server picks the fish and when it bites; you wait, the bobber dips, and Reel (or
 *     F) has to come while it's down, or the fish gets away; FishLine draws it in the scene;
 *   - what you caught, for a few seconds;
 *   - the Tackle box: your album, the creel (sell to Pete for coins, grill for food), rods and bait,
 *     and the biggest catch board with the fishing season, if one is on.
 * Its ref opens the Tackle box on a tab (`open(tab)`), for the HUD's fishing card.
 */

import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import { useConfig, useConnection } from 'wagmi'
import { FishIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import Profile from '@/components/Profile'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, declined, islandError, shortStep } from '@/lib/islandClient'
import { sameAddress } from '@/lib/address'
import { BAIT_PACKS, COIN_BAIT, DAILY_CAST_CAP, FISH, FISH_RARITY, FISHING_SPOTS, FREE_CASTS, GRILL_FOOD, RODS, cmFormat } from '@/config/islandFish'
import { DIG_PERIOD_HOURS } from '@/config/islandDig'
import PayWith from './PayWith'
import usePayChain from './usePayChain'
import styles from './FishHud.module.scss'

const TABS = [
  { id: 'album', label: 'Album' },
  { id: 'creel', label: 'Creel' },
  { id: 'gear', label: 'Rods & bait' },
  { id: 'board', label: 'Biggest' },
]

// How long a catch shows, and how long after the bite's window the reel is called for you (ms)
const REVEAL_MS = 4500
const LATE_CHECK_MS = 450

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en')
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** "in 3 days" / "in 5 hours" until a time (ms). */
const until = (ms) => {
  const hours = Math.max(1, Math.round((ms - Date.now()) / 3_600_000))
  return hours >= 36 ? relative.format(Math.round(hours / 24), 'day') : relative.format(hours, 'hour')
}

/** The spots a fish lives at, for the album: "the pier, the open sea". */
const homes = (id) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(
    Object.values(FISHING_SPOTS)
      .filter((spot) => spot.fish[id] >= 1)
      .map((spot) => spot.name),
  )

/**
 * @param {Object} props
 * @param {React.Ref} props.ref opens the Tackle box: `open(tab)`
 * @param {ReturnType<import('./useIslandFish').default>} props.fishing
 * @param {Object} props.digging useIslandDig's: your coins, pearls and food live there
 * @param {'pier'|'pool'|'swamp'|'sea'|null} props.spot where you can fish now, or null
 * @param {boolean} props.active false while a panel (or the map) has the screen
 * @param {(cast: object|null) => void} props.onCast the cast in progress, for FishLine in the scene
 */
export default function FishHud({ ref, fishing, digging, spot, active, onCast }) {
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { me, season, board, cast: castLine, reel: reelIn, trade } = fishing
  const digger = digging.me
  const [cast, setCast] = useState(null)
  const [caught, setCaught] = useState(null)
  const [busy, setBusy] = useState(null)
  const [tab, setTab] = useState('album')
  const box = useRef(null)
  const lateTimer = useRef(null)

  useImperativeHandle(
    ref,
    () => ({
      open: (to = 'album') => {
        setTab(to)
        box.current?.open()
      },
    }),
    [],
  )

  // The scene draws whatever cast is out
  useEffect(() => {
    onCast(cast?.biteAt ? cast : null)
  }, [cast, onCast])

  const castsLeft = me ? Math.min(me.free + me.bait, Math.max(0, me.cap - me.castsToday)) : null
  const canCast = active && spot !== null && !cast

  const reel = async () => {
    if (!cast?.biteAt || cast.reeling) return
    window.clearTimeout(lateTimer.current)
    setCast((current) => (current ? { ...current, reeling: true } : current))
    try {
      const result = await reelIn()
      setCaught({ ...result, at: Date.now() })
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
    } finally {
      setCast(null)
    }
  }

  const begin = async () => {
    if (!canCast) return
    if (!address) return openConnect()
    const where = spot
    setCaught(null)
    setCast({ spot: where, starting: true })
    const sentAt = Date.now()
    try {
      const { biteInMs, windowMs } = await castLine(where)
      // The server started its clock about halfway through the request
      const at = sentAt + (Date.now() - sentAt) / 2
      setCast({ spot: where, at, biteAt: at + biteInMs, endsAt: at + biteInMs + windowMs })
    } catch (error) {
      setCast(null)
      if (error.status === 402) {
        setTab('gear')
        box.current?.open()
      } else if (!declined(error)) toast(islandError(error), 'error')
    }
  }

  // Missed the bite: once its window has passed, reel in for you (the server says it got away)
  useEffect(() => {
    if (!cast?.endsAt || cast.reeling) return undefined
    lateTimer.current = window.setTimeout(reel, Math.max(0, cast.endsAt - Date.now() + LATE_CHECK_MS))
    return () => window.clearTimeout(lateTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast?.endsAt, cast?.reeling])

  // Rowing off or walking away leaves the line behind (set while rendering, so no extra frame shows it)
  if (cast && !cast.reeling && cast.spot !== spot) setCast(null)

  // A clock for the bite: the Reel button lights while the bobber is down
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!cast?.biteAt) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 50)
    return () => window.clearInterval(timer)
  }, [cast?.biteAt])
  const biting = Boolean(cast?.biteAt) && now >= cast.biteAt && now < cast.endsAt
  const windowLeft = biting ? (cast.endsAt - now) / (cast.endsAt - cast.biteAt) : 0

  // F casts, and reels while a line is out
  useEffect(() => {
    if (!active) return undefined
    const down = (event) => {
      if (event.code !== 'KeyF' || event.repeat || event.target.closest?.('input, textarea, [contenteditable]')) return
      if (cast?.biteAt) reel()
      else if (canCast) begin()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  })

  // A catch shows for a few seconds
  useEffect(() => {
    if (!caught) return undefined
    const hide = window.setTimeout(() => setCaught(null), REVEAL_MS)
    return () => window.clearTimeout(hide)
  }, [caught])

  const run = async (id, label, work, done) => {
    if (!address) return openConnect()
    setBusy({ id, step: label })
    try {
      const result = await work()
      const message = typeof done === 'function' ? done(result) : done
      if (message) toast(message, 'success')
      digging.refresh()
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const buyBait = async (pack) => {
    if (!address) return openConnect()
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'bait', items: [pack.id], onStep: (step) => setBusy({ id: pack.id, step }) })
      toast(result ? `${pack.name}: yours. Tight lines!` : 'Payment sent. Your bait will arrive shortly.', result ? 'success' : 'info')
      fishing.refresh()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const creel = me?.creel ?? {}
  const creelValue = Object.entries(creel).reduce((sum, [id, n]) => sum + (FISH[id]?.coins ?? 0) * n, 0)
  const rod = RODS[me?.rod ?? 0]
  const nextRod = RODS[(me?.rod ?? 0) + 1] ?? null
  const coins = digger?.coins ?? 0
  const pearls = digger?.finds?.gem ?? 0
  const affordRod = nextRod && (nextRod.give.coins ? coins >= nextRod.give.coins : pearls >= nextRod.give.gem)
  const fish = caught?.caught ? FISH[caught.caught.fish] : null

  return (
    <>
      {/* Where you can fish: the Fish button, or the line out */}
      {active && spot !== null && !cast && (
        <button type="button" className={styles.fish} onClick={begin} aria-label={`Fish at ${FISHING_SPOTS[spot].name}`}>
          <FishIcon size={20} weight="fill" aria-hidden="true" />
          <span className={styles.fish__label}>Fish</span>
          {castsLeft !== null && <span className={styles.fish__count}>{castsLeft}</span>}
          <kbd className={styles.fish__key}>F</kbd>
        </button>
      )}
      {cast && (
        <div className={styles.line} role="status">
          {!cast.biteAt ? (
            <span className={styles.line__wait}>
              <Spinner size={14} label="Casting" /> Casting…
            </span>
          ) : biting || cast.reeling ? (
            <button type="button" className={clsx(styles.line__reel, styles['line__reel--bite'])} onClick={reel} disabled={cast.reeling}>
              <span className={styles['line__reel-text']}>{cast.reeling ? 'Reeling…' : 'Bite! Reel!'}</span>
              <span className={styles.line__bar} style={{ '--left': windowLeft }} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className={styles.line__reel} onClick={reel}>
              <span className={styles['line__reel-text']}>Wait for the bite…</span>
              <small>Reel when the bobber dips. Too soon scares it off.</small>
            </button>
          )}
        </div>
      )}

      {/* What came up */}
      {caught && (
        <div className={clsx(styles.catch, fish && styles[`catch--${fish.rarity}`])} role="status" onClick={() => setCaught(null)}>
          {fish ? (
            <>
              <span className={styles.catch__emoji} aria-hidden="true">
                {fish.emoji}
              </span>
              <strong>{fish.name}</strong>
              <span className={styles.catch__size}>{cmFormat.format(caught.caught.cm)}</span>
              <span className={styles.catch__tags}>
                <span className={styles.catch__rarity}>{FISH_RARITY[fish.rarity].name}</span>
                {caught.caught.firstOfKind && <span>New in your album!</span>}
                {caught.caught.personalBest && <span>Your biggest yet!</span>}
                {caught.caught.leading && <span>🏆 Leading the season!</span>}
                {caught.caught.points > 0 && <span>+{caught.caught.points} pts</span>}
              </span>
            </>
          ) : (
            <>
              <span className={styles.catch__emoji} aria-hidden="true">
                💨
              </span>
              <strong>It got away!</strong>
              <span className={styles.catch__note}>{caught.escaped === 'early' ? 'You reeled before it bit, and scared it off.' : 'Too slow: reel while the bobber is down.'}</span>
            </>
          )}
        </div>
      )}

      {/* The Tackle box */}
      <IslandSheet ref={box} className={styles.box} lightDismiss aria-label="Tackle box">
        <div className={styles.box__top}>
          <header className={styles.box__head}>
            <h2>🎣 Tackle box</h2>
            <button type="button" className={styles.box__close} onClick={() => box.current?.close()} aria-label="Close">
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </header>
          <div className={styles.box__counts}>
            <div>
              <strong>
                {me ? me.free : '–'}
                {me && <small>/{me.daily}</small>}
              </strong>
              <span>free casts</span>
            </div>
            <div>
              <strong>{me ? whole.format(me.bait) : '–'}</strong>
              <span>bait</span>
            </div>
            <div>
              <strong>{rod.emoji}</strong>
              <span>{rod.name}</span>
            </div>
          </div>
          <div className={styles.box__tabs} role="tablist" aria-label="Tackle box">
            {TABS.map((entry) => (
              <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} className={clsx(styles.box__tab, tab === entry.id && styles['box__tab--on'])} onClick={() => setTab(entry.id)}>
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.box__body} role="tabpanel">
          {tab === 'album' && (
            <>
              <p className={styles.box__hint}>
                Fish at the end of the pier, by the waterfall pool, at the swamp, or row out to sea for the biggest. You get {FREE_CASTS} free casts every {DIG_PERIOD_HOURS} hours and up to {DAILY_CAST_CAP} a day. Wait for the bobber to dip, then reel.
              </p>
              <ul className={styles.album}>
                {Object.values(FISH).map((entry) => {
                  const mine = me?.album?.[entry.id]
                  return (
                    <li
                      key={entry.id}
                      className={clsx(styles.album__fish, !mine && styles['album__fish--unknown'])}
                      style={{ '--rarity': FISH_RARITY[entry.rarity].color }}
                      title={mine ? entry.note : `Lives at ${homes(entry.id)}`}
                    >
                      <span className={styles.album__emoji} aria-hidden="true">
                        {mine ? entry.emoji : '❔'}
                      </span>
                      <strong className={styles.album__name}>{mine ? entry.name : '???'}</strong>
                      <small className={styles.album__rarity}>{FISH_RARITY[entry.rarity].name}</small>
                      <small className={styles.album__stat}>{mine ? `×${whole.format(mine.n)} · ${cmFormat.format(mine.best)}` : homes(entry.id)}</small>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          {tab === 'creel' && (
            <>
              <p className={styles.box__hint}>Your catch. Trader Pete buys fish for coins, or grill one for +{GRILL_FOOD} food.</p>
              {Object.keys(creel).length === 0 ? (
                <p className={styles.box__empty}>Nothing in the creel yet. Go catch something!</p>
              ) : (
                <>
                  <ul className={styles.creel}>
                    {Object.entries(creel).map(([id, n]) => {
                      const entry = FISH[id]
                      return (
                        <li key={id} className={styles.creel__row}>
                          <span className={styles.creel__name}>
                            <span aria-hidden="true">{entry.emoji}</span> {entry.name} <small>×{n}</small>
                          </span>
                          <span className={styles.creel__actions}>
                            <button type="button" className={styles.box__btn} disabled={Boolean(busy)} onClick={() => run(`grill:${id}`, 'Grilling…', () => trade('grill', id), (result) => `🔥 Grilled ${entry.name}${result.food ? `: +${result.food} food` : ''}`)}>
                              {busy?.id === `grill:${id}` ? <Spinner size={12} label="Grilling" /> : 'Grill'}
                            </button>
                            <button type="button" className={styles.box__btn} disabled={Boolean(busy)} onClick={() => run(`sell:${id}`, 'Selling…', () => trade('sell', id), (result) => `Sold for ${whole.format(result.coins)} coins`)}>
                              {busy?.id === `sell:${id}` ? <Spinner size={12} label="Selling" /> : `Sell · ${whole.format(entry.coins * n)}`}
                            </button>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <button type="button" className={clsx(styles.box__btn, styles['box__btn--primary'])} disabled={Boolean(busy)} onClick={() => run('sell-all', 'Selling…', () => trade('sell'), (result) => `Pete paid ${whole.format(result.coins)} coins. Pleasure doing business!`)}>
                    {busy?.id === 'sell-all' ? <Spinner size={12} label="Selling" /> : `Sell everything · ${whole.format(creelValue)} coins`}
                  </button>
                </>
              )}
            </>
          )}

          {tab === 'gear' && (
            <>
              <h3 className={styles.box__title}>Rods</h3>
              <ul className={styles.rods}>
                {RODS.map((entry) => (
                  <li key={entry.id} className={clsx(styles.rods__rod, entry.level === rod.level && styles['rods__rod--mine'])}>
                    <span className={styles.rods__name}>
                      {entry.emoji} {entry.name}
                    </span>
                    <small>
                      Bites in {entry.bite[0] / 1000}–{entry.bite[1] / 1000} s, {entry.window / 1000} s to reel
                      {entry.level > 0 ? `, ${entry.level === 1 ? 'more rare fish' : 'best odds and bigger fish'}` : ''}
                    </small>
                    {entry.level === rod.level ? (
                      <span className={styles.rods__have}>Yours</span>
                    ) : entry.level < rod.level ? null : entry.level === rod.level + 1 ? (
                      <button type="button" className={clsx(styles.box__btn, styles['box__btn--primary'])} disabled={Boolean(busy) || !affordRod} onClick={() => run('rod', 'Buying…', () => trade('rod'), `${entry.name}: yours!`)}>
                        {busy?.id === 'rod' ? <Spinner size={12} label="Buying" /> : entry.give.coins ? `${whole.format(entry.give.coins)} coins` : `${entry.give.gem} pearls`}
                      </button>
                    ) : (
                      <span className={styles.rods__have}>{entry.give.coins ? `${whole.format(entry.give.coins)} coins` : `${entry.give.gem} pearls`}</span>
                    )}
                  </li>
                ))}
              </ul>
              <h3 className={styles.box__title}>Bait</h3>
              <p className={styles.box__hint}>Each bait is one more cast once your free ones are used. It never runs out of date.</p>
              <button type="button" className={styles.box__btn} disabled={Boolean(busy) || coins < COIN_BAIT.coins} onClick={() => run('coin-bait', 'Buying…', () => trade('bait'), `+${COIN_BAIT.bait} bait`)}>
                {busy?.id === 'coin-bait' ? <Spinner size={12} label="Buying" /> : `${COIN_BAIT.bait} bait for ${COIN_BAIT.coins} coins`}
              </button>
              <PayWith className={styles.box__pay} />
              <div className={styles.packs}>
                {Object.values(BAIT_PACKS).map((pack) => (
                  <button key={pack.id} type="button" className={styles.packs__pack} onClick={() => buyBait(pack)} disabled={Boolean(busy)}>
                    <span className={styles.packs__name}>🪱 {pack.name}</span>
                    <span className={styles.packs__price}>
                      {busy?.id === pack.id ? (
                        <>
                          <Spinner size={12} label={busy.step} /> {shortStep(busy.step)}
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

          {tab === 'board' && (
            <>
              {season && (
                <div className={styles.season}>
                  <h3 className={styles.box__title}>
                    🏆 {season.name}: {lyx.format(season.prizeLyx)} LYX
                  </h3>
                  <p className={styles.box__hint}>
                    {season.winner
                      ? 'This fishing season is over. The longest fish won.'
                      : season.active
                        ? `The longest single fish caught before it ends wins the prize. Ends ${until(season.endsAt)}.${season.potShare > 0 ? ' The prize grows with every bait and dig pack sold.' : ''}`
                        : 'This fishing season has ended. The winner is being worked out.'}
                  </p>
                  {season.mine && (
                    <p className={styles.season__mine}>
                      Your best: {FISH[season.mine.fish]?.name} · {cmFormat.format(season.mine.cm)}
                      {season.myRank ? ` · #${season.myRank}` : ''}
                    </p>
                  )}
                  <CatchList rows={season.board} me={address} winner={season.winner} />
                </div>
              )}
              <h3 className={styles.box__title}>Biggest catches of all time</h3>
              <p className={styles.box__hint}>Each angler’s longest fish. Only the length counts, so bait can’t buy a place here.</p>
              {board ? <CatchList rows={board.top} me={address} /> : <Spinner size={16} label="Loading" />}
              {board?.me && (
                <p className={styles.season__mine}>
                  You: {FISH[board.me.fish]?.name} · {cmFormat.format(board.me.cm)} · #{board.me.rank}
                </p>
              )}
            </>
          )}
        </div>
      </IslandSheet>
    </>
  )
}

/** A board of catches: place, angler, fish and length. */
function CatchList({ rows, me, winner = null }) {
  if (!rows?.length) return <p className={styles.box__empty}>No catches yet. Be the first!</p>
  return (
    <ol className={styles.board}>
      {rows.map((row, i) => (
        <li key={row.wallet} className={clsx(styles.board__row, sameAddress(row.wallet, me) && styles['board__row--me'])}>
          <span className={styles.board__place}>{winner && sameAddress(row.wallet, winner) ? '🏆' : i + 1}</span>
          <Profile creator={row.wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
          <span className={styles.board__fish}>
            {FISH[row.fish]?.emoji} {cmFormat.format(row.cm)}
          </span>
        </li>
      ))}
    </ol>
  )
}
