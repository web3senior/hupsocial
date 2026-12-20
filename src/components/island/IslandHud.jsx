'use client'

/**
 * @file components/island/IslandHud.jsx
 * @description Hup Island's game HUD, in the shared glass kit (components/game-hud):
 *   top left   the app menu, your player card (picture in a gold ring with your place on the
 *              all-time treasure leaderboard, and your points against the hunter one place up; a tap
 *              opens the leaderboard) with a small settings button after your score, and where you
 *              are, a picker to travel to the pier, your own islands or the market
 *   left       your resources: water and food, coins, pearls, digs (with + for dig packs and, when
 *              you're out, when more come), the season's LYX jackpot and your bag. On a phone they
 *              wait behind one button (your digs and coins) that opens them in a panel from the left
 *   top right  the minimap and the page's own buttons
 *   bottom     the dock
 * Each card opens what it's about: the Treasure dialog's tabs, the leaderboard or How to play
 * (DigHud's). While you decorate an island only the top right stays, clear of the editor, with the
 * menu and settings moved over to it. In Map view a scale control replaces the minimap.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { AnchorIcon, BackpackIcon, BuildingsIcon, CaretDownIcon, CaretRightIcon, HouseLineIcon, InfoIcon, PlusIcon, ShovelIcon, SpiralIcon, StorefrontIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import NativePopover from '@/components/ui/NativePopover'
import { HudBar, HudCard, HudPips } from '@/components/game-hud/GameHud'
import { toast } from '@/components/NextToast'
import { openConnect } from '@/lib/connectDialog'
import { declined, islandError } from '@/lib/islandClient'
import { DAILY_DIG_CAP, DIG_PERIOD_HOURS, FINDS, FREE_DIGS, GOLDEN_PIECES, SHOVELS, nextDigPeriodAt } from '@/config/islandDig'
import { HUNGRY_AT, NEEDS_MAX, THIRSTY_AT } from '@/config/islandNeeds'
import { FISH, cmFormat } from '@/config/islandFish'
import CoinIcon from './CoinIcon'
import PearlIcon from './PearlIcon'
import ShovelTierIcon from './ShovelTierIcon'
import IslandMinimap from './IslandMinimap'
import styles from './IslandHud.module.scss'

const count = new Intl.NumberFormat('en', { notation: 'compact' })
const whole = new Intl.NumberFormat('en')
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })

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

/** A palm on a little sand island in the shallows: the place card's picture. */
function PalmIsland({ className }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <ellipse cx="24" cy="40" rx="20" ry="5.5" fill="#8fe3f0" opacity="0.7" />
      <path d="M8 39.5 C12 32, 36 32, 40 39.5 C33 42.5, 15 42.5, 8 39.5 Z" fill="#f3d48f" stroke="#c99a4b" strokeWidth="1" />
      <path d="M23 37 C23.5 29, 25 22, 28.5 15.5" fill="none" stroke="#9a6532" strokeWidth="3" strokeLinecap="round" />
      <path d="M23 37 C23.5 29, 25 22, 28.5 15.5" fill="none" stroke="#c48a4c" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="1.6 2.4" />
      <path d="M28.5 15.5 C22 10.5, 14 12, 10.5 17.5 C16 15.5, 22 15.5, 28.5 15.5 Z" fill="#43b05c" stroke="#2c7d3f" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M28.5 15.5 C33 9.5, 41 10, 44 15.5 C38.5 13.8, 33.5 14.2, 28.5 15.5 Z" fill="#4cc06a" stroke="#2c7d3f" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M28.5 15.5 C26.5 8.5, 30 4, 35 3.5 C31.5 7, 30 11, 28.5 15.5 Z" fill="#58c972" stroke="#2c7d3f" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M28.5 15.5 C21 17, 17.5 22.5, 18 27.5 C20.5 22.5, 24 19, 28.5 15.5 Z" fill="#3aa352" stroke="#2c7d3f" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M28.5 15.5 C35 17, 39 22, 38.5 27 C36 22.5, 32.5 19, 28.5 15.5 Z" fill="#3aa352" stroke="#2c7d3f" strokeWidth="0.9" strokeLinejoin="round" />
      <circle cx="27.2" cy="17.4" r="1.6" fill="#7a4a22" />
      <circle cx="29.8" cy="17.6" r="1.6" fill="#6b3f1c" />
    </svg>
  )
}

/** Water or food: its pips and number, red once it's low. */
function NeedCard({ kind, value, low, note }) {
  const label = kind === 'water' ? 'Water' : 'Food'
  return (
    <HudCard className={clsx(styles.res, styles['res--need'], value < low && styles['res--low'])} title={`${label}: ${value}/${NEEDS_MAX}${note ? ` · ${note}` : ''}`}>
      <span className={styles.res__icon} aria-hidden="true">
        {kind === 'water' ? '💧' : '🍖'}
      </span>
      <span className={styles.res__label}>{label}</span>
      <HudPips value={value} max={NEEDS_MAX} tone={kind} low={low} label={label} />
      <span className={styles.res__value}>{value}</span>
    </HudCard>
  )
}

/**
 * @param {{
 *   digging: ReturnType<typeof import('./useIslandDig').default>,
 *   address?: string, name: string, picture?: string|null,
 *   view: 'walk'|'map'|'edit',
 *   place: { label: string, sub: string },
 *   myPlots: Array<{ id: number }>, plotNames: Map<number, string>,
 *   onTravel: (plotId: number|null|'portal') => void, onFindIsland: () => void,
 *   onTreasure: (tab: string) => void, onBoard: (tab?: string) => void,
 *   fishing: Object, onFishing: (tab?: string) => void,
 *   mapRef: React.RefObject<HTMLButtonElement|null>, onMap: () => void, mapControl: React.ReactNode,
 *   menu: React.ReactNode, settings: React.ReactNode, buttons: React.ReactNode, dock: React.ReactNode,
 * }} props `menu` is the app menu button, `settings` the page's settings button, `buttons` the
 *   page's own (who's here), `dock` its dock.
 */
export default function IslandHud({ digging, fishing, address, name, picture, view, place, myPlots, plotNames, onTravel, onFindIsland, onTreasure, onBoard, onFishing, mapRef, onMap, mapControl, menu, settings, buttons, dock }) {
  const { me, season, board, signedIn, signIn } = digging
  // A clock for "more digs in 5h 12m", ticking every half minute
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

  const ready = Boolean(address && signedIn && me)
  // Your place on the all-time leaderboard (none until your first points)
  const rank = board?.me?.rank ?? null
  const points = board?.me?.points ?? 0
  // The points of the hunter one place up (null at #1)
  const next = board?.me?.next ?? null
  const shovel = SHOVELS[me?.level ?? 0]
  const finds = me?.finds ?? {}

  // What you can still dig: your free and bought digs, but never past today's cap
  const cap = me?.cap ?? DAILY_DIG_CAP
  const capLeft = me ? Math.max(0, cap - (me.dugToday ?? 0)) : null
  const capped = capLeft === 0
  const digsLeft = me ? Math.min(me.free + me.shovels, capLeft) : null
  const outOfDigs = digsLeft === 0
  const allDug = digging.spots.length > 0 && digging.spots.every((spot) => spot.dug)
  const nextIn = timeUntil(clock, capped ? nextMidnightUtc(clock || 0) : nextDigPeriodAt(clock || 0))
  const nextNote = capped
    ? { title: 'Daily limit reached', text: `You’ve dug ${cap} times today, the most anyone can, so no one can empty the island alone. It resets at midnight UTC.`, when: 'More digs in' }
    : outOfDigs
      ? { title: 'You’re out of digs', text: `You get ${me?.daily ?? FREE_DIGS} free digs every ${DIG_PERIOD_HOURS} hours. Dig packs give you more right away.`, when: 'Free digs and new spots in' }
      : { title: 'This round’s spots are all dug', text: `Every gold X on the island has been dug up. Fresh spots appear every ${DIG_PERIOD_HOURS} hours, first come, first served.`, when: 'New spots in' }
  const mood = me?.thirsty && me?.hungry ? 'hungry and thirsty' : me?.thirsty ? 'thirsty: no running' : me?.hungry ? 'hungry: slower digs' : me?.wellFed ? 'well fed: luckier digs' : null

  // On a phone the cards live in a panel (the drawer): a card's action closes it first
  const drawer = useRef(null)
  const go = (tab) => {
    drawer.current?.close()
    onTreasure(tab)
  }
  const goBoard = (tab) => {
    drawer.current?.close()
    onBoard(tab)
  }
  const goFishing = (tab) => {
    drawer.current?.close()
    onFishing(tab)
  }
  // Fishing: casts you can still make (free and bait, never past today's cap), and a fishing season
  const angler = fishing?.me ?? null
  const castsLeft = angler ? Math.min(angler.free + angler.bait, Math.max(0, angler.cap - angler.castsToday)) : null
  const fishSeason = fishing?.season ?? null
  const showFishSeason = fishSeason && (fishSeason.active || (fishSeason.winner && !fishSeason.paid))
  const lowNeeds = ready && (me.water < THIRSTY_AT || me.food < HUNGRY_AT)

  const startSignIn = () => signIn().catch((error) => !declined(error) && toast(islandError(error), 'error'))
  const showSeason = season && (season.active || (season.winner && !season.paid))
  const editing = view === 'edit'

  // Your resource cards: in the left column on a computer, in the drawer on a phone
  const cards = (
    <>
      {/* The season's LYX jackpot: your golden pieces, or who found it until they're paid */}
      {showSeason && (
        <HudCard as="button" className={clsx(styles.res, styles['res--jackpot'])} onClick={() => (season.winner ? goBoard('seasons') : go('season'))} title={season.winner ? 'The jackpot has been found: see every season' : 'Season jackpot: find all four golden pieces'}>
          <span className={styles.res__icon} aria-hidden="true">
            🏴‍☠️
          </span>
          <span className={styles.res__label}>Jackpot</span>
          <span className={styles.res__value}>
            {lyx.format(season.jackpotLyx)} LYX{season.active && season.potShare > 0 ? ' ↑' : ''}
          </span>
          <span className={styles.res__pieces} aria-label={season.winner ? 'Found' : `${season.pieces.length} of 4 golden pieces`}>
            {season.winner ? (
              <span className={styles['res__pieces-note']}>Found!</span>
            ) : (
              GOLDEN_PIECES.map((piece) => <span key={piece.id} className={clsx(styles.res__piece, season.pieces.includes(piece.id) && styles['res__piece--found'])} title={piece.name} />)
            )}
          </span>
        </HudCard>
      )}

      {/* A fishing season: its prize, and your longest fish so far */}
      {showFishSeason && (
        <HudCard as="button" className={clsx(styles.res, styles['res--jackpot'])} onClick={() => goFishing('board')} title={fishSeason.winner ? 'The fishing season is over: see who won' : 'Fishing season: the longest fish wins'}>
          <span className={styles.res__icon} aria-hidden="true">
            🏆
          </span>
          <span className={styles.res__label}>Fishing</span>
          <span className={styles.res__value}>{lyx.format(fishSeason.prizeLyx)} LYX</span>
          <span className={styles.res__pieces}>
            <span className={styles['res__pieces-note']}>
              {fishSeason.winner ? 'Won!' : fishSeason.mine ? `Best ${FISH[fishSeason.mine.fish]?.emoji ?? ''} ${cmFormat.format(fishSeason.mine.cm)}` : 'Longest fish wins'}
            </span>
          </span>
        </HudCard>
      )}

      {ready && (
        <>
          <NeedCard kind="water" value={me.water} low={THIRSTY_AT} note={mood} />
          <NeedCard kind="food" value={me.food} low={HUNGRY_AT} note={mood} />
          <HudCard as="button" className={styles.res} onClick={() => go('shovels')} title="Coins: spend them at Trader Pete’s">
            <span className={styles.res__icon} aria-hidden="true">
              <CoinIcon size={20} />
            </span>
            <span className={styles.res__label}>Coins</span>
            <span className={styles.res__value}>{count.format(me.coins)}</span>
          </HudCard>
          <HudCard as="button" className={styles.res} onClick={() => go('finds')} title="Pearls: rare finds, 10 trade for a golden shovel">
            <span className={styles.res__icon} aria-hidden="true">
              <PearlIcon size={20} />
            </span>
            <span className={styles.res__label}>Pearls</span>
            <span className={styles.res__value}>{whole.format(finds.gem ?? 0)}</span>
          </HudCard>
          <HudCard className={clsx(styles.res, styles['res--digs'])}>
            <button type="button" className={styles.res__main} onClick={() => go('shovels')} title={`${shovel.name}: digs left today`}>
              <span className={styles.res__icon} aria-hidden="true">
                <ShovelTierIcon kind={shovel.id} size={22} />
              </span>
              <span className={styles.res__label}>Digs</span>
              <span className={styles.res__value}>{digsLeft}</span>
            </button>
            {(outOfDigs || allDug) && (
              <NativePopover
                placement="right-start"
                className={styles.pop}
                trigger={
                  <button type="button" className={styles.res__timer} aria-label={`${nextNote.title}. ${nextNote.when} ${nextIn}. More info`}>
                    {nextIn}
                    <InfoIcon size={12} weight="bold" aria-hidden="true" />
                  </button>
                }
              >
                {({ close }) => (
                  <div className={styles.note} role="status">
                    <strong>{nextNote.title}</strong>
                    <p>{nextNote.text}</p>
                    <p className={styles.note__when}>
                      {nextNote.when} <strong>{nextIn}</strong>
                    </p>
                    {outOfDigs && !capped && (
                      <button type="button" className={styles.note__more} onClick={() => { close(); go('digs') }}>
                        Get more digs
                      </button>
                    )}
                  </div>
                )}
              </NativePopover>
            )}
            {!capped && (
              <button type="button" className={styles.res__plus} onClick={() => go('digs')} aria-label="Get more digs" title="Get more digs">
                <PlusIcon size={12} weight="bold" aria-hidden="true" />
              </button>
            )}
          </HudCard>
          <HudCard as="button" className={styles.res} onClick={() => goFishing('album')} title="Fishing: casts left, your album, creel and rods">
            <span className={styles.res__icon} aria-hidden="true">
              🎣
            </span>
            <span className={styles.res__label}>Casts</span>
            <span className={styles.res__value}>{castsLeft ?? '–'}</span>
          </HudCard>
          <HudCard as="button" className={clsx(styles.res, styles['res--bag'])} onClick={() => go('finds')} title="Your finds">
            <span className={styles.res__bag}>
              <span>
                {FINDS.shell.emoji} {whole.format(finds.shell ?? 0)}
              </span>
              <span>
                {FINDS['map-piece'].emoji} {whole.format(finds['map-piece'] ?? 0)}
              </span>
            </span>
            <span className={styles.res__expand}>Bag</span>
          </HudCard>
        </>
      )}
    </>
  )

  return (
    <div className={clsx(styles.hud, editing && styles['hud--editing'])}>
      {/* Top left: menu, you and where you are, then your resources */}
      {!editing && (
        <div className={styles.hud__left}>
          {/* The app menu first, top left where it always was, then you: your picture in a gold
              ring with your place on the leaderboard, and your points against the hunter one place up.
              The whole card is one button laid over it (a tap opens the leaderboard, or connects or
              signs you in), so the small settings button can sit in it, right after your score */}
          <div className={styles.hud__top}>
            {menu}
            <div className={clsx(styles.player, !address && styles['player--cta'])}>
              <button
                type="button"
                className={styles.player__hit}
                onClick={() => (!address ? openConnect() : signedIn ? onBoard() : startSignIn())}
                aria-label={
                  !address
                    ? 'Connect to play: dig for treasure, climb the board'
                    : signedIn
                      ? `${name}, ${rank ? `#${rank} on the leaderboard with ${whole.format(points)} points` : 'not on the leaderboard yet'}. Open the leaderboard`
                      : 'Sign in to dig for treasure'
                }
              />
              <span className={styles.player__ring} aria-hidden="true">
                <span className={styles.player__photo}>
                  {!address ? <ShovelIcon size={26} weight="fill" /> : picture ? <img src={picture} alt="" /> : name.slice(0, 1).toUpperCase()}
                </span>
                {address && signedIn && rank && <span className={styles.player__rank}>{rank < 1000 ? rank : count.format(rank)}</span>}
              </span>
              <span className={styles.player__card}>
                <strong className={styles.player__name} aria-hidden="true">
                  {address ? name : 'Connect to play'}
                </strong>
                {address && signedIn && (
                  <HudBar className={styles.player__bar} tone="gold" value={next ? points : 1} max={next ?? 1} label={next ? `${whole.format(points)} of the ${whole.format(next)} points the next place has` : 'Top of the leaderboard'} />
                )}
                <span className={styles.player__line}>
                  {!address ? (
                    <span className={styles.player__score} aria-hidden="true">
                      Dig for treasure, climb the board
                    </span>
                  ) : signedIn ? (
                    <span className={styles.player__score} title={next ? `${whole.format(next - points + 1)} more points to move up a place` : 'You’re #1'} aria-hidden="true">
                      {next ? `${whole.format(points)} / ${whole.format(next)}` : `${whole.format(points)} pts · #1`}
                    </span>
                  ) : (
                    <span className={clsx(styles.player__score, styles['player__score--cta'])} aria-hidden="true">
                      Sign in to dig for treasure
                    </span>
                  )}
                  {settings}
                </span>
              </span>
            </div>
          </div>

          {/* Where you are, and a quick way somewhere else */}
          <NativePopover
            placement="bottom-start"
            className={styles.pop}
            trigger={
              <button type="button" className={styles.place} aria-label={`You’re at ${place.label}, ${place.sub}. Travel`}>
                <PalmIsland className={styles.place__art} />
                <span className={styles.place__text}>
                  <strong>
                    {place.label}
                    <CaretDownIcon size={13} weight="fill" aria-hidden="true" />
                  </strong>
                  <span>
                    <BuildingsIcon size={14} weight="duotone" aria-hidden="true" />
                    {place.sub}
                  </span>
                </span>
              </button>
            }
          >
            {({ close }) => (
              <div className={styles.menu}>
                <p className={styles.menu__head}>Travel</p>
                <button type="button" className={styles.menu__row} onClick={() => { onTravel(null); close() }}>
                  <AnchorIcon size={16} weight="bold" aria-hidden="true" />
                  Hup Island · the pier
                </button>
                <button type="button" className={styles.menu__row} onClick={() => { onTravel('portal'); close() }}>
                  <SpiralIcon size={16} weight="bold" aria-hidden="true" />
                  World Portal
                </button>
                {myPlots.map((plot) => (
                  <button key={plot.id} type="button" className={styles.menu__row} onClick={() => { onTravel(plot.id); close() }}>
                    <HouseLineIcon size={16} weight="bold" aria-hidden="true" />
                    {plotNames.get(plot.id) ? `${plotNames.get(plot.id)} · #${plot.id}` : `My island #${plot.id}`}
                  </button>
                ))}
                <button type="button" className={styles.menu__row} onClick={() => { onFindIsland(); close() }}>
                  <StorefrontIcon size={16} weight="bold" aria-hidden="true" />
                  {myPlots.length ? 'Find another island' : 'Find an island to own'}
                </button>
              </div>
            )}
          </NativePopover>

          <div className={styles.hud__resources}>{cards}</div>

          {/* Phones: the cards step off the screen behind one button with your digs and coins (and
              a red dot when you're thirsty or hungry), which opens them in a panel from the left */}
          {(ready || showSeason) && (
            <button type="button" className={styles.stats} onClick={() => drawer.current?.open()} aria-label={`Your resources${lowNeeds ? ': low on water or food' : ''}`} aria-haspopup="dialog">
              <BackpackIcon size={18} weight="duotone" aria-hidden="true" />
              {ready ? (
                <>
                  <span className={styles.stats__item}>
                    <ShovelTierIcon kind={shovel.id} size={16} />
                    {digsLeft}
                  </span>
                  <span className={styles.stats__item}>
                    <CoinIcon size={15} />
                    {count.format(me.coins)}
                  </span>
                </>
              ) : (
                <span className={styles.stats__item}>🏴‍☠️ {lyx.format(season.jackpotLyx)} LYX</span>
              )}
              <CaretRightIcon size={12} weight="bold" aria-hidden="true" />
              {lowNeeds && <span className={styles.stats__alert} />}
            </button>
          )}
        </div>
      )}

      {/* Top right: the minimap and the page's buttons */}
      <div className={styles.hud__right}>
        {view === 'walk' && <IslandMinimap mapRef={mapRef} spots={digging.spots} privateSpots={me?.privateSpots} chest={me?.chest} jackpot={season?.chest} onOpen={onMap} />}
        <div className={clsx(styles.hud__buttons, view === 'map' && styles['hud__buttons--map'])}>
          {buttons}
          {/* While building the left column steps aside, so settings and the menu wait here */}
          {editing && (
            <>
              {settings}
              {menu}
            </>
          )}
        </div>
        {view === 'map' && mapControl}
      </div>

      {view !== 'edit' && <div className={styles.hud__dock}>{dock}</div>}

      {/* The phone panel with every resource card (the same cards as the column on a computer) */}
      <NativeDialog ref={drawer} className={styles.drawer} lightDismiss aria-label="Your resources">
        <header className={styles.drawer__head}>
          <strong>Your resources</strong>
          <button type="button" className={styles.drawer__close} onClick={() => drawer.current?.close()} aria-label="Close">
            <XIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </header>
        <div className={styles.drawer__cards}>{cards}</div>
      </NativeDialog>
    </div>
  )
}
