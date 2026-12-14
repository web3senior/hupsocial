'use client'

/**
 * @file components/island/ClubDeck.jsx
 * @description Playing the Hup Club's decks. Near the club, a card says who's on the decks and what
 * they're playing. At the DJ booth a button takes the decks, or a place in line when someone has
 * them (and leaves the line again). On the decks, a panel docked at the bottom plays them for the
 * whole island: the track, the tempo, a filter, echo, parts of the mix cut out, the light scene, a
 * drop, the minutes left and a way off. The server (islandClub, through useIslandPresence's `deck`)
 * decides who may do what; this only shows the deck as it stands (clubLive). `ClubDeckWatch`, in the
 * scene, tells IslandWorld whether you're at the booth or in the club.
 */

import { useEffect, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import clsx from 'clsx'
import { HeadphonesIcon, LightningIcon, SignOutIcon } from '@phosphor-icons/react'
import { useProfile } from '@/hooks/useProfile'
import { HudCard } from '@/components/game-hud/GameHud'
import { CLUB, CLUB_SPOTS, clubAt } from './terrain'
import { BPM_RANGE, PARTS, SCENES, TRACKS } from './clubTracks'
import { beatAt, serverNow, useClubLive } from './clubLive'
import styles from './ClubDeck.module.scss'

/** Where the DJ stands behind the decks, facing the floor (as Walker's reset takes it). */
export const BOOTH_SPOT = { ...clubAt(CLUB_SPOTS.dj.x, CLUB_SPOTS.dj.z - 0.85), facing: CLUB.facing }
// How near the booth you take the decks from (the server allows a little more), and how near the
// club's middle its card shows
const BOOTH_REACH = 4
const CLUB_REACH = 26
// A slider's changes go to the server at most this often (ms)
const SEND_GAP = 120

/** Tells IslandWorld whether you're at the booth ('booth'), elsewhere in the club ('club') or away (null). */
export function ClubDeckWatch({ onWhere }) {
  const last = useRef({ at: 0, where: undefined })
  useFrame(({ scene, clock }) => {
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.25) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const { x, z } = visitor.position
    const where = Math.hypot(x - BOOTH_SPOT.x, z - BOOTH_SPOT.z) <= BOOTH_REACH ? 'booth' : Math.hypot(x - CLUB.x, z - CLUB.z) <= CLUB_REACH ? 'club' : null
    if (where !== last.current.where) {
      last.current.where = where
      onWhere(where)
    }
  })
  return null
}

/** Minutes left of a set ending at `until` (server ms), as `now` (server ms) has it. */
const minutesLeft = (until, now) => Math.max(0, Math.ceil((until - now) / 60_000))

/** The server's time, ticking every few seconds (for the minutes left and the drop button). */
function useServerClock(every = 2000) {
  const [now, setNow] = useState(() => serverNow())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(serverNow()), every)
    return () => window.clearInterval(timer)
  }, [every])
  return now
}

/** A DJ's name: their profile's, or their wallet shortened. */
function useDjName(id) {
  const wallet = id?.startsWith('w:') ? id.slice(2) : null
  const { profile } = useProfile(wallet || undefined)
  if (!id) return null
  return wallet ? profile?.username || profile?.name || `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : 'Islander'
}

/** Who's on the decks and what's playing, while you're in the club. */
function NowPlaying({ live, now }) {
  const name = useDjName(live.dj)
  const track = TRACKS[live.track] ?? TRACKS[0]
  return (
    <HudCard className={styles.playing} role="status">
      <HeadphonesIcon size={18} weight="fill" aria-hidden="true" />
      <span className={styles.playing__text}>
        <strong>{live.dj ? `DJ ${name}` : 'House DJ'}</strong>
        <span className={styles.playing__track}>
          {track.name} · {live.bpm} BPM{live.dj ? ` · ${minutesLeft(live.until, now)} min left` : ''}
        </span>
      </span>
    </HudCard>
  )
}

/** The panel on the decks: everything the DJ plays with. */
function DeckPanel({ live, now, deck }) {
  const [bpm, setBpm] = useState(live.bpm)
  const [filter, setFilter] = useState(live.filter)
  const sentAt = useRef(0)
  const pending = useRef(null)
  useEffect(() => () => window.clearTimeout(pending.current), [])

  /** Sends a slider's value now, or soon if one went out a moment ago (the last one always lands). */
  const sendSoon = (fields) => {
    window.clearTimeout(pending.current)
    const wait = SEND_GAP - (Date.now() - sentAt.current)
    const send = () => {
      sentAt.current = Date.now()
      deck('set', fields)
    }
    if (wait <= 0) send()
    else pending.current = window.setTimeout(send, wait)
  }

  const beat = beatAt(now, live)
  const building = live.drop !== null && beat < live.drop + 4
  const toggleMute = (bit) => deck('set', { mutes: live.mutes ^ bit })

  return (
    <section className={styles.deck} aria-label="DJ decks">
      <header className={styles.deck__head}>
        <HeadphonesIcon size={18} weight="fill" aria-hidden="true" />
        <strong className={styles.deck__title}>You’re on the decks</strong>
        <span className={styles.deck__time}>{minutesLeft(live.until, now)} min left</span>
        <button type="button" className={styles.deck__leave} onClick={() => deck('leave')}>
          <SignOutIcon size={14} weight="bold" aria-hidden="true" />
          Leave
        </button>
      </header>

      <div className={styles.deck__row} role="group" aria-label="Track">
        <span className={styles.deck__label}>Track</span>
        <div className={styles.deck__chips}>
          {TRACKS.map((track, k) => (
            <button
              key={track.id}
              type="button"
              className={clsx(styles.deck__chip, live.track === k && styles['deck__chip--on'])}
              aria-pressed={live.track === k}
              onClick={() => {
                setBpm(track.bpm)
                deck('set', { track: k, bpm: track.bpm })
              }}
            >
              {track.name}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.deck__sliders}>
        <label className={styles.deck__slider}>
          <span className={styles.deck__label}>Tempo {bpm} BPM</span>
          <input
            type="range"
            min={BPM_RANGE[0]}
            max={BPM_RANGE[1]}
            step={1}
            value={bpm}
            onChange={(event) => {
              const next = Number(event.target.value)
              setBpm(next)
              sendSoon({ bpm: next })
            }}
          />
        </label>
        <label className={styles.deck__slider}>
          <span className={styles.deck__label}>Filter</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={filter}
            onChange={(event) => {
              const next = Number(event.target.value)
              setFilter(next)
              sendSoon({ filter: next })
            }}
          />
        </label>
      </div>

      <div className={styles.deck__row} role="group" aria-label="Mix">
        <span className={styles.deck__label}>Mix</span>
        <div className={styles.deck__chips}>
          {PARTS.map((part) => {
            const playing = (live.mutes & part.bit) === 0
            return (
              <button key={part.id} type="button" className={clsx(styles.deck__chip, playing && styles['deck__chip--on'])} aria-pressed={playing} onClick={() => toggleMute(part.bit)}>
                {part.label}
              </button>
            )
          })}
          <button type="button" className={clsx(styles.deck__chip, live.echo && styles['deck__chip--on'])} aria-pressed={live.echo} onClick={() => deck('set', { echo: !live.echo })}>
            Echo
          </button>
        </div>
      </div>

      <div className={styles.deck__row} role="group" aria-label="Lights">
        <span className={styles.deck__label}>Lights</span>
        <div className={styles.deck__chips}>
          {SCENES.map((scene, k) => (
            <button key={scene.id} type="button" className={clsx(styles.deck__chip, live.scene === k && styles['deck__chip--on'])} aria-pressed={live.scene === k} onClick={() => deck('set', { scene: k })}>
              <span className={styles.deck__swatch} style={{ background: `linear-gradient(90deg, ${scene.colors.join(', ')})` }} aria-hidden="true" />
              {scene.name}
            </button>
          ))}
        </div>
      </div>

      <button type="button" className={styles.deck__drop} disabled={building} onClick={() => deck('drop')}>
        <LightningIcon size={18} weight="fill" aria-hidden="true" />
        {building ? 'Building up…' : 'Drop'}
      </button>
    </section>
  )
}

/**
 * The club's HUD: the now-playing card in the club, the take-the-decks button at the booth, and the
 * deck panel while you're the DJ.
 * @param {{ where: 'booth'|'club'|null, me: string|null, signedIn: boolean, deck: (action: string, fields?: object) => void }} props
 */
export default function ClubDeck({ where, me, signedIn, deck }) {
  const live = useClubLive()
  const now = useServerClock()
  const mine = Boolean(me) && live.dj === me
  const place = me ? live.line.indexOf(me) : -1
  return (
    <>
      {where && !mine && <NowPlaying live={live} now={now} />}
      {mine && <DeckPanel key={live.dj} live={live} now={now} deck={deck} />}
      {where === 'booth' && !mine && (
        <button type="button" className={styles.take} onClick={() => deck(place >= 0 ? 'leave' : 'take')}>
          <HeadphonesIcon size={20} weight="fill" aria-hidden="true" />
          {place >= 0 ? `In line, number ${place + 1} · Leave the line` : live.dj ? 'Join the line for the decks' : signedIn ? 'Take the decks' : 'Sign in to DJ'}
        </button>
      )}
    </>
  )
}

/** Whether you just became the DJ (so IslandWorld walks you to the booth). */
export function useBecameDj(me, onStage) {
  const live = useClubLive()
  const was = useRef(null)
  useEffect(() => {
    const mine = Boolean(me) && live.dj === me
    if (mine && was.current !== live.dj + live.until) onStage(BOOTH_SPOT)
    was.current = mine ? live.dj + live.until : null
  }, [me, live.dj, live.until, onStage])
}
