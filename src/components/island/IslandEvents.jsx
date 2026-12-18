'use client'

/**
 * @file components/island/IslandEvents.jsx
 * @description Island events, from the HUD's dock or a LIVE sign over an island (EventBeacons):
 * what's on now and coming up, each in the viewer's own time zone, with who can come, how many
 * are going and who, a walk there and "I'm going"; and, for island owners, hosting one: the island, the
 * kind, a title, when and for how long, and who can come (anyone, invited wallets, or holders of
 * a token on LUKSO, Base or Ethereum). Data from useIslandEvents.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { CalendarPlusIcon, CheckIcon, LockSimpleIcon, MapPinIcon, UsersThreeIcon, XIcon } from '@phosphor-icons/react'
import {
  EVENT_ABOUT_MAX,
  EVENT_ACCESS,
  EVENT_GATE_NAME_MAX,
  EVENT_KINDS,
  EVENT_MAX_INVITES,
  EVENT_TITLE_MAX,
  GATE_CHAINS,
  findEventKind,
  findGateChain,
} from '@/config/islandEvents'
import { sameAddress } from '@/lib/address'
import { declined, islandError } from '@/lib/islandClient'
import { Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import { toast } from '@/components/NextToast'
import IslandSheet from './IslandSheet'
import styles from './IslandEvents.module.scss'

const dayTime = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const count = new Intl.NumberFormat(undefined, { notation: 'compact' })
const zone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return null
  }
})()

const DURATIONS = [30, 60, 90, 120, 180, 240, 360, 720]
const durationLabel = (minutes) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`)

/** "in 3 hours", "in 2 days", "in 5 minutes": the nearest whole unit. */
const fromNow = (seconds) => {
  const abs = Math.abs(seconds)
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  return relative.format(Math.round(seconds / 86400), 'day')
}

/** A local time for a datetime-local field: the next whole hour from now. */
const nextHourValue = () => {
  const at = new Date()
  at.setMinutes(0, 0, 0)
  at.setHours(at.getHours() + 1)
  const pad = (n) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:00`
}

/** Who can come, as a badge. */
function AccessBadge({ event }) {
  if (event.access === 'open') return <span className={styles.badge}>Open to all</span>
  const chain = event.gate ? findGateChain(event.gate.chain) : null
  return (
    <span className={clsx(styles.badge, styles['badge--gated'])}>
      <LockSimpleIcon size={11} weight="bold" aria-hidden="true" />
      {event.access === 'invite' ? 'Invite only' : `${event.gate?.name || 'Token'} holders${chain ? ` · ${chain.name}` : ''}`}
    </span>
  )
}

/** Faces shown on a card before "See all" */
const FACES = 6

/**
 * Who's going besides the host: a row of overlapping faces (each opens that profile) and, behind
 * "See all", every guest by name. The list names the earliest guests; past them it says how many more.
 */
function Guests({ event, hosting }) {
  const [open, setOpen] = useState(false)
  const guests = event.guests ?? []
  if (!guests.length) return null
  // `going` counts the host too
  const total = Math.max(guests.length, event.going - 1)
  const unnamed = total - guests.length
  return (
    <div className={styles.guests}>
      <div className={styles.guests__row}>
        <ul className={styles.guests__faces} aria-label="Guests">
          {guests.slice(0, FACES).map((wallet) => (
            <li key={wallet} className={styles.guests__face}>
              <Profile creator={wallet} variant="imageOnly" size={24} fingerprint={false} imageCard />
            </li>
          ))}
        </ul>
        <button type="button" className={styles.guests__toggle} onClick={() => setOpen((shown) => !shown)} aria-expanded={open}>
          {open ? 'Hide' : `${count.format(total)} ${total === 1 ? 'guest' : 'guests'}${hosting ? ' coming' : ''} · See all`}
        </button>
      </div>
      {open && (
        <>
          <ul className={styles.guests__list}>
            {guests.map((wallet) => (
              <li key={wallet}>
                <Profile creator={wallet} variant="compact" size={22} fingerprint={false} minimal badgeSize="xs" />
              </li>
            ))}
          </ul>
          {unnamed > 0 && <p className={styles.events__hint}>and {count.format(unnamed)} more</p>}
        </>
      )}
    </div>
  )
}

function EventCard({ event, nowSec, address, focused, busy, confirming, onGo, onRsvp, onCancel }) {
  const kind = findEventKind(event.kind)
  const live = event.startsAt <= nowSec
  const hosting = sameAddress(event.host, address)
  const ref = useRef(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focused])
  return (
    <li ref={ref} className={clsx(styles.event, live && styles['event--live'], focused && styles['event--focused'])}>
      <div className={styles.event__top}>
        <span className={styles.event__emoji} aria-hidden="true">
          {kind?.emoji ?? '🎉'}
        </span>
        <div className={styles.event__text}>
          <strong className={styles.event__title}>{event.title}</strong>
          <span className={styles.event__when}>
            {live ? (
              <>
                <span className={styles.event__live}>Live</span> until {timeOnly.format(event.endsAt * 1000)}
              </>
            ) : (
              <>
                {dayTime.format(event.startsAt * 1000)} · {fromNow(event.startsAt - nowSec)}
              </>
            )}
          </span>
        </div>
      </div>
      {event.about && <p className={styles.event__about}>{event.about}</p>}
      <div className={styles.event__meta}>
        <span className={styles.event__where}>
          <MapPinIcon size={12} weight="bold" aria-hidden="true" />
          {event.plotName ? `${event.plotName} · #${event.plot}` : `Island #${event.plot}`}
        </span>
        <AccessBadge event={event} />
        <span className={styles.event__going}>
          <UsersThreeIcon size={12} weight="bold" aria-hidden="true" />
          {count.format(event.going)} going
        </span>
        {event.invited && !hosting && <span className={clsx(styles.badge, styles['badge--you'])}>You’re invited</span>}
      </div>
      <div className={styles.event__host}>
        <span>Hosted by</span>
        <Profile creator={event.host} variant="compact" size={16} fingerprint={false} minimal badgeSize="xs" />
      </div>
      <Guests event={event} hosting={hosting} />
      <div className={styles.event__actions}>
        <button type="button" className={styles.event__go} onClick={() => onGo(event.plot)}>
          {live ? 'Join now' : 'Go there'}
        </button>
        {hosting ? (
          <button type="button" className={clsx(styles.event__quiet, confirming && styles['event__quiet--confirm'])} onClick={() => onCancel(event)} disabled={busy === event.id}>
            {confirming ? 'Tap again to call off' : 'Call off'}
          </button>
        ) : (
          <button
            type="button"
            className={clsx(styles.event__rsvp, event.youGoing && styles['event__rsvp--on'])}
            onClick={() => onRsvp(event, !event.youGoing)}
            disabled={busy === event.id}
            aria-pressed={Boolean(event.youGoing)}
          >
            {busy === event.id ? <Spinner size={12} label="Saving" /> : event.youGoing && <CheckIcon size={13} weight="bold" aria-hidden="true" />}
            {event.youGoing ? 'Going' : 'I’m going'}
          </button>
        )}
      </div>
    </li>
  )
}

/** Hosting an event on one of your islands. */
function HostForm({ myPlots, names, onCreate }) {
  const [plot, setPlot] = useState(myPlots[0]?.id ?? '')
  const [kind, setKind] = useState('party')
  const [title, setTitle] = useState('')
  const [about, setAbout] = useState('')
  const [now, setNow] = useState(false)
  const [start, setStart] = useState(nextHourValue)
  const [minutes, setMinutes] = useState(60)
  const [access, setAccess] = useState('open')
  const [invites, setInvites] = useState('')
  const [gateChain, setGateChain] = useState(GATE_CHAINS[0].id)
  const [gateToken, setGateToken] = useState('')
  const [gateName, setGateName] = useState('')
  const [saving, setSaving] = useState(false)

  if (!myPlots.length) return <p className={styles.events__hint}>Own a mini island to host events on it. Find one at the real estate office or in the Market.</p>

  const submit = async (event) => {
    event.preventDefault()
    const startsAt = now ? Math.floor(Date.now() / 1000) : Math.floor(new Date(start).getTime() / 1000)
    if (!Number.isFinite(startsAt)) return toast('Pick when it starts', 'error')
    setSaving(true)
    try {
      await onCreate({
        plot: Number(plot),
        kind,
        title,
        about,
        startsAt,
        minutes,
        access,
        invites: access === 'invite' ? invites : undefined,
        gate: access === 'token' ? { chain: gateChain, token: gateToken.trim(), name: gateName } : undefined,
      })
    } catch (caught) {
      if (!declined(caught)) toast(islandError(caught), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.form__field}>
        <span className={styles.form__label}>Island</span>
        <select className={styles.form__input} value={plot} onChange={(event) => setPlot(event.target.value)}>
          {myPlots.map((held) => (
            <option key={held.id} value={held.id}>
              {names.get(held.id) ? `${names.get(held.id)} · #${held.id}` : `Island #${held.id}`}
            </option>
          ))}
        </select>
      </label>

      <fieldset className={styles.form__field}>
        <legend className={styles.form__label}>Kind</legend>
        <div className={styles.form__chips}>
          {EVENT_KINDS.map((option) => (
            <button key={option.id} type="button" className={clsx(styles.chip, kind === option.id && styles['chip--on'])} onClick={() => setKind(option.id)} aria-pressed={kind === option.id} title={option.blurb}>
              <span aria-hidden="true">{option.emoji}</span> {option.name}
            </button>
          ))}
        </div>
      </fieldset>

      <label className={styles.form__field}>
        <span className={styles.form__label}>Title</span>
        <input className={styles.form__input} value={title} maxLength={EVENT_TITLE_MAX} onChange={(event) => setTitle(event.target.value)} placeholder="Sunset fishing on the reef" required />
      </label>

      <label className={styles.form__field}>
        <span className={styles.form__label}>About (optional)</span>
        <textarea className={clsx(styles.form__input, styles.form__area)} value={about} maxLength={EVENT_ABOUT_MAX} rows={2} onChange={(event) => setAbout(event.target.value)} placeholder="Bring a rod. Best catch wins a shout-out." />
      </label>

      <div className={styles.form__row}>
        <label className={styles.form__field}>
          <span className={styles.form__label}>Starts</span>
          <input className={styles.form__input} type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} disabled={now} required={!now} />
        </label>
        <label className={styles.form__field}>
          <span className={styles.form__label}>Runs for</span>
          <select className={styles.form__input} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
            {DURATIONS.map((option) => (
              <option key={option} value={option}>
                {durationLabel(option)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={styles.form__check}>
        <input type="checkbox" checked={now} onChange={(event) => setNow(event.target.checked)} />
        Start it right now
      </label>
      <p className={styles.events__hint}>Times are in your time zone{zone ? ` (${zone})` : ''}. Everyone sees them in their own.</p>

      <fieldset className={styles.form__field}>
        <legend className={styles.form__label}>Who can come</legend>
        <div className={styles.form__chips}>
          {EVENT_ACCESS.map((option) => (
            <button key={option.id} type="button" className={clsx(styles.chip, access === option.id && styles['chip--on'])} onClick={() => setAccess(option.id)} aria-pressed={access === option.id} title={option.blurb}>
              {option.name}
            </button>
          ))}
        </div>
        <small className={styles.events__hint}>{EVENT_ACCESS.find((option) => option.id === access)?.blurb} Guests of a private event are the only ones who can watch your TV while it’s on.</small>
      </fieldset>

      {access === 'invite' && (
        <label className={styles.form__field}>
          <span className={styles.form__label}>Invite (wallet or profile addresses, up to {EVENT_MAX_INVITES})</span>
          <textarea className={clsx(styles.form__input, styles.form__area)} value={invites} rows={3} onChange={(event) => setInvites(event.target.value)} placeholder="0x…, 0x…" required />
        </label>
      )}

      {access === 'token' && (
        <>
          <div className={styles.form__row}>
            <label className={styles.form__field}>
              <span className={styles.form__label}>Network</span>
              <select className={styles.form__input} value={gateChain} onChange={(event) => setGateChain(Number(event.target.value))}>
                {GATE_CHAINS.map((chain) => (
                  <option key={chain.id} value={chain.id}>
                    {chain.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.form__field}>
              <span className={styles.form__label}>Token name (optional)</span>
              <input className={styles.form__input} value={gateName} maxLength={EVENT_GATE_NAME_MAX} onChange={(event) => setGateName(event.target.value)} placeholder="HUP" />
            </label>
          </div>
          <label className={styles.form__field}>
            <span className={styles.form__label}>Token contract address</span>
            <input className={styles.form__input} value={gateToken} onChange={(event) => setGateToken(event.target.value)} placeholder="0x…" spellCheck={false} required />
          </label>
        </>
      )}

      <button type="submit" className={styles.form__submit} disabled={saving || !title.trim()}>
        {saving ? <Spinner size={14} label="Saving" /> : <CalendarPlusIcon size={16} weight="bold" aria-hidden="true" />}
        Host this event
      </button>
    </form>
  )
}

/**
 * @param {{ open: boolean, focus?: number|null, address?: string, events: ReturnType<typeof import('./useIslandEvents').default>, myPlots: Array<{ id: number }>, names: Map<number, string>, onGo: (plot: number) => void, onConnect: () => void, onExited: () => void }} props
 * `focus`: an event to scroll to (a LIVE sign was tapped).
 */
export default function IslandEvents({ open, focus = null, address, events, myPlots, names, onGo, onConnect, onExited }) {
  const dialogRef = useRef(null)
  const [tab, setTab] = useState('list')
  const [busy, setBusy] = useState(null)
  // The event whose Call off was tapped once: a second tap within a few seconds calls it off
  const [confirming, setConfirming] = useState(null)
  useEffect(() => {
    if (confirming === null) return undefined
    const timer = window.setTimeout(() => setConfirming(null), 4000)
    return () => window.clearTimeout(timer)
  }, [confirming])

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const close = () => dialogRef.current?.close()
  const live = useMemo(() => events.events.filter((event) => event.startsAt <= events.nowSec), [events.events, events.nowSec])
  const upcoming = useMemo(() => events.events.filter((event) => event.startsAt > events.nowSec), [events.events, events.nowSec])

  const go = (plot) => {
    close()
    onGo(plot)
  }
  const rsvp = async (event, going) => {
    if (!address) return onConnect()
    setBusy(event.id)
    try {
      await events.rsvp(event.id, going)
      if (going) toast(`You’re going to ${event.title}. You’ll hear when it’s about to start.`, 'success')
    } catch (caught) {
      if (!declined(caught)) toast(islandError(caught), 'error')
    } finally {
      setBusy(null)
    }
  }
  const cancel = async (event) => {
    if (confirming !== event.id) return setConfirming(event.id)
    setConfirming(null)
    setBusy(event.id)
    try {
      await events.cancel(event.id)
      toast('Event called off', 'info')
    } catch (caught) {
      if (!declined(caught)) toast(islandError(caught), 'error')
    } finally {
      setBusy(null)
    }
  }
  const create = async (fields) => {
    await events.create(fields)
    toast('Your event is on the island calendar', 'success')
    setTab('list')
  }

  const card = (event) => (
    <EventCard key={event.id} event={event} nowSec={events.nowSec} address={address} focused={focus === event.id} busy={busy} confirming={confirming === event.id} onGo={go} onRsvp={rsvp} onCancel={cancel} />
  )

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.events} aria-label="Island events" onExited={onExited}>
      {open && (
        <>
          <header className={styles.events__head}>
            <strong className={styles.events__title}>Island events</strong>
            <button type="button" className={styles.events__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          <div className={styles.tabs} role="tablist" aria-label="Events">
            <button type="button" role="tab" aria-selected={tab === 'list'} className={clsx(styles.tabs__tab, tab === 'list' && styles['tabs__tab--on'])} onClick={() => setTab('list')}>
              What’s on
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'host'}
              className={clsx(styles.tabs__tab, tab === 'host' && styles['tabs__tab--on'])}
              onClick={() => (address ? setTab('host') : onConnect())}
            >
              Host an event
            </button>
          </div>

          {tab === 'list' ? (
            !events.loaded && !events.error ? (
              <p className={styles.events__hint}>
                <Spinner size={14} label="Loading events" /> Loading events…
              </p>
            ) : events.error && !events.loaded ? (
              <p className={styles.events__hint}>{islandError(events.error)}</p>
            ) : (
              <>
                {live.length > 0 && (
                  <section className={styles.events__group} aria-label="On now">
                    <h3 className={styles.events__label}>On now</h3>
                    <ul className={styles.events__list}>{live.map(card)}</ul>
                  </section>
                )}
                <section className={styles.events__group} aria-label="Coming up">
                  <h3 className={styles.events__label}>Coming up</h3>
                  {upcoming.length ? (
                    <ul className={styles.events__list}>{upcoming.map(card)}</ul>
                  ) : (
                    <p className={styles.events__hint}>Nothing planned yet. Own an island? Host the first one: a party, a watch party on your TV, or a fishing trip.</p>
                  )}
                </section>
              </>
            )
          ) : (
            <HostForm myPlots={myPlots} names={names} onCreate={create} />
          )}
        </>
      )}
    </IslandSheet>
  )
}
