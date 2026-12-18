/**
 * @file lib/islandEvents.js
 * @description Hup Island events, server side (config/islandEvents.js). An island's owner hosts an
 * event on it: a kind, a title, when it starts and how long it runs, and who can come (anyone, the
 * wallets they invite, or holders of a token on a network they pick). Anyone signed in can say
 * they're going, if they can come; the host always is. Invitees hear about it when it's made, and
 * everyone going hears when it's about to start. Server-only.
 *
 * There's no scheduler: the "starting soon" notifications go out from the first read of the events
 * list inside the reminder window (remindSoon), marked sent so they go out once.
 *
 * A token gate reads `balanceOf(wallet)` onchain, which LSP7, LSP8, ERC20 and ERC721 all answer the
 * same way, for the wallet itself: a Universal Profile's holdings are the profile's, not its
 * controller's. Any balance above nothing counts.
 */

import { ethers } from 'ethers'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { findPlot } from '@/config/islandPlots'
import {
  EVENT_ABOUT_MAX,
  EVENT_GATE_NAME_MAX,
  EVENT_MAX_DAYS_AHEAD,
  EVENT_MAX_INVITES,
  EVENT_MAX_MINUTES,
  EVENT_MAX_PER_HOST,
  EVENT_MIN_MINUTES,
  EVENT_REMIND_MINUTES,
  EVENT_TITLE_MAX,
  findEventKind,
  findGateChain,
} from '@/config/islandEvents'
import { LayoutError } from '@/lib/islandLayout'
import { isTransportError, withServerProvider } from '@/lib/serverRpc'

const now = () => Math.floor(Date.now() / 1000)
// An event may start a moment ago: "now" picked in a form is already past by the time it's saved
const START_GRACE_SECONDS = 5 * 60
const LIST_LIMIT = 60
// The guests each listed event names (earliest first), on top of how many are going
const GUESTS_SHOWN = 30
const BALANCE_ABI = ['function balanceOf(address owner) view returns (uint256)']
// A holder check this recent is trusted, so a list of events doesn't read the chain for each
const GATE_TTL_MS = 5 * 60_000
const gateCache = new Map()
// An invite's time, the same for everyone it reaches: the app shows each reader their own zone
const utcTime = new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The events tables missing: a clear 503 naming the migration instead of a crash. */
export const eventTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE') return null
  console.warn('[ISLAND_EVENTS_MISSING]: apply deploy/migrations/20261218-island-events-tv.sql')
  return new LayoutError('Island events are not set up on this deployment yet', 503)
}

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()

/** A row as the browser sees it; `viewer` extras are added by the caller. */
const shape = (row) => ({
  id: Number(row.id),
  plot: Number(row.plot_id),
  plotName: row.plot_name || null,
  host: row.host_address,
  kind: row.kind,
  title: row.title,
  about: row.about,
  startsAt: Number(row.starts_at),
  endsAt: Number(row.ends_at),
  access: row.access,
  gate: row.access === 'token' ? { chain: Number(row.gate_chain), token: row.gate_token, name: row.gate_name || null } : null,
  going: Number(row.going ?? 0),
})

// --- Who can come ---

/** Whether `wallet` holds any of the token on its network, read onchain (briefly remembered). */
async function holdsToken(chainId, token, wallet) {
  const key = `${chainId}:${token}:${wallet}`
  const known = gateCache.get(key)
  if (known && Date.now() - known.at < GATE_TTL_MS) return known.holds
  let balance
  try {
    balance = await withServerProvider(chainId, (provider) => new ethers.Contract(token, BALANCE_ABI, provider).balanceOf(wallet))
  } catch (error) {
    if (isTransportError(error)) throw new LayoutError('Could not check the token right now, try again shortly', 503)
    // A revert: not a token this wallet can hold
    balance = 0n
  }
  const holds = BigInt(balance) > 0n
  gateCache.set(key, { holds, at: Date.now() })
  return holds
}

/**
 * Whether `wallet` can come to an event: its host always; anyone to an open one; an invitee to an
 * invite-only one; a holder of the token to a token-gated one.
 * @param {object} event a shaped event (or a row: access, host, gate)
 */
export async function canAttend(db, event, wallet) {
  const who = normalizeAddress(wallet)
  if (!isEvmAddress(who)) return false
  if (who === event.host) return true
  if (event.access === 'open') return true
  if (event.access === 'invite') {
    const [[invite]] = await db.execute('SELECT 1 AS yes FROM island_event_invites WHERE event_id = ? AND wallet_address = ?', [event.id, who])
    return Boolean(invite)
  }
  if (event.access === 'token' && event.gate?.token) return holdsToken(event.gate.chain, event.gate.token, who)
  return false
}

/** The event running on an island right now, or null (and null before the events migration). */
export async function liveEventOn(db, plotId) {
  const at = now()
  const [[row]] = await db
    .execute('SELECT * FROM island_events WHERE plot_id = ? AND cancelled_at IS NULL AND starts_at <= ? AND ends_at > ? ORDER BY starts_at LIMIT 1', [Number(plotId), at, at])
    .catch((error) => {
      if (error?.code === 'ER_NO_SUCH_TABLE') return [[]]
      throw error
    })
  return row ? shape(row) : null
}

// --- Notifications ---

async function notify(db, { to, from, type, title, message, plot, data }) {
  try {
    await db.execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, ?, 'user', ?, 42, ?, ?, ?, ?, 'pending', 'skipped')`,
      [to, from, type, from, title, message, `/islands?island=${plot}`, JSON.stringify({ ...data, offchain: true })],
    )
  } catch (error) {
    console.warn('[ISLAND_EVENT_NOTIFY]:', error.message)
  }
}

/**
 * "Starting soon" for every event inside the reminder window that hasn't had one: each is marked
 * first (only the read that marks it sends), then everyone going hears, its host included.
 */
async function remindSoon(db) {
  const at = now()
  const [due] = await db.execute(
    'SELECT * FROM island_events WHERE cancelled_at IS NULL AND reminded_at IS NULL AND starts_at <= ? AND ends_at > ? LIMIT 20',
    [at + EVENT_REMIND_MINUTES * 60, at],
  )
  for (const row of due) {
    const [marked] = await db.execute('UPDATE island_events SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL', [at, row.id])
    if (!marked.affectedRows) continue
    const [going] = await db.execute('SELECT wallet_address FROM island_event_rsvps WHERE event_id = ?', [row.id])
    const started = Number(row.starts_at) <= at
    for (const { wallet_address: to } of going) {
      await notify(db, {
        to,
        from: row.host_address,
        type: 'island_event_soon',
        title: started ? 'Your island event has started' : 'Your island event starts soon',
        message: `${row.title} ${started ? 'is on now' : 'starts soon'} on island #${row.plot_id}. Come along!`,
        plot: row.plot_id,
        data: { event: Number(row.id), plot: Number(row.plot_id) },
      })
    }
  }
}

// --- Reads ---

/**
 * Events that haven't ended, soonest first, with how many are going and the first of their guests
 * (`guests`, wallets, the host left out). With a viewer, each says
 * whether they're going (`youGoing`) and whether they're invited (`invited`).
 * @param {string|null} viewer the signed-in wallet, if any
 */
export async function listEvents(db, viewer) {
  await remindSoon(db).catch((error) => {
    if (error?.code === 'ER_NO_SUCH_TABLE') throw eventTablesMissing(error)
    console.warn('[ISLAND_EVENT_REMIND]:', error?.message)
  })
  const at = now()
  const [rows] = await db.execute(
    `SELECT e.*, p.name AS plot_name, (SELECT COUNT(*) FROM island_event_rsvps r WHERE r.event_id = e.id) AS going
     FROM island_events e LEFT JOIN island_plots p ON p.plot_id = e.plot_id
     WHERE e.cancelled_at IS NULL AND e.ends_at > ?
     ORDER BY e.starts_at LIMIT ${LIST_LIMIT}`,
    [at],
  )
  const events = rows.map(shape)
  // Who's going, besides the host (the card names the host on its own line)
  if (events.length) {
    const [rsvps] = await db.query('SELECT event_id, wallet_address FROM island_event_rsvps WHERE event_id IN (?) ORDER BY created_at, wallet_address', [events.map((event) => event.id)])
    const byEvent = new Map(events.map((event) => [event.id, event]))
    for (const event of events) event.guests = []
    for (const row of rsvps) {
      const event = byEvent.get(Number(row.event_id))
      if (event && row.wallet_address !== event.host && event.guests.length < GUESTS_SHOWN) event.guests.push(row.wallet_address)
    }
  }
  const who = normalizeAddress(viewer)
  if (isEvmAddress(who) && events.length) {
    const ids = events.map((event) => event.id)
    const [[mine], [invites]] = await Promise.all([
      db.query('SELECT event_id FROM island_event_rsvps WHERE wallet_address = ? AND event_id IN (?)', [who, ids]),
      db.query('SELECT event_id FROM island_event_invites WHERE wallet_address = ? AND event_id IN (?)', [who, ids]),
    ])
    const going = new Set(mine.map((row) => Number(row.event_id)))
    const invited = new Set(invites.map((row) => Number(row.event_id)))
    for (const event of events) {
      event.youGoing = going.has(event.id)
      event.invited = invited.has(event.id)
    }
  }
  return { events, serverTime: at }
}

// --- Hosting ---

/** The invitees of an invite-only event: valid, distinct wallets other than the host. */
function normalizeInvites(list, host) {
  const wallets = [...new Set((Array.isArray(list) ? list : String(list ?? '').split(/[\s,]+/)).map((entry) => normalizeAddress(String(entry).trim())).filter(Boolean))]
  const bad = wallets.find((wallet) => !isEvmAddress(wallet))
  if (bad) throw new LayoutError(`${bad} is not a wallet address`)
  const invites = wallets.filter((wallet) => wallet !== host)
  if (!invites.length) throw new LayoutError('Invite at least one wallet')
  if (invites.length > EVENT_MAX_INVITES) throw new LayoutError(`Invite up to ${EVENT_MAX_INVITES} wallets`)
  return invites
}

/**
 * Hosts an event on one of the host's islands.
 * @param {Object} body `{ plot, kind, title, about?, startsAt (unix seconds), minutes, access, invites?, gate?: { chain, token, name? } }`
 */
export async function createEvent(db, wallet, body) {
  const host = normalizeAddress(wallet)
  const plot = findPlot(body?.plot)
  if (!plot) throw new LayoutError('Choose one of your islands')
  const [[held]] = await db.execute('SELECT owner_address FROM island_plots WHERE plot_id = ?', [plot.id])
  if (!held || held.owner_address !== host) throw new LayoutError('Only the island’s owner can host an event on it', 403)

  const kind = findEventKind(body?.kind)
  if (!kind) throw new LayoutError('Choose what kind of event it is')
  const title = clean(body?.title)
  if (!title) throw new LayoutError('Give your event a title')
  if ([...title].length > EVENT_TITLE_MAX) throw new LayoutError(`A title is at most ${EVENT_TITLE_MAX} characters`)
  const about = clean(body?.about)
  if ([...about].length > EVENT_ABOUT_MAX) throw new LayoutError(`The description is at most ${EVENT_ABOUT_MAX} characters`)

  const at = now()
  const startsAt = Math.floor(Number(body?.startsAt))
  if (!Number.isFinite(startsAt) || startsAt < at - START_GRACE_SECONDS) throw new LayoutError('Pick a start time that hasn’t passed')
  if (startsAt > at + EVENT_MAX_DAYS_AHEAD * 86400) throw new LayoutError(`Events can be set up to ${EVENT_MAX_DAYS_AHEAD} days ahead`)
  const minutes = Math.floor(Number(body?.minutes))
  if (!(minutes >= EVENT_MIN_MINUTES && minutes <= EVENT_MAX_MINUTES)) throw new LayoutError(`An event runs ${EVENT_MIN_MINUTES} minutes to ${EVENT_MAX_MINUTES / 60} hours`)
  const endsAt = Math.max(startsAt, at) + minutes * 60

  const access = ['open', 'invite', 'token'].includes(body?.access) ? body.access : null
  if (!access) throw new LayoutError('Choose who can come')
  const invites = access === 'invite' ? normalizeInvites(body?.invites, host) : []
  let gate = null
  if (access === 'token') {
    const chain = findGateChain(body?.gate?.chain)
    if (!chain) throw new LayoutError('Choose the network the token is on')
    const token = normalizeAddress(body?.gate?.token)
    if (!isEvmAddress(token)) throw new LayoutError('Paste the token’s contract address')
    const name = clean(body?.gate?.name)
    if ([...name].length > EVENT_GATE_NAME_MAX) throw new LayoutError(`The token’s name is at most ${EVENT_GATE_NAME_MAX} characters`)
    // A contract that can't say what a wallet holds isn't a token anyone could show up with
    const answers = await withServerProvider(chain.id, async (provider) => {
      if ((await provider.getCode(token)) === '0x') return false
      try {
        await new ethers.Contract(token, BALANCE_ABI, provider).balanceOf(host)
        return true
      } catch (error) {
        if (isTransportError(error)) throw error
        return false
      }
    }).catch((error) => {
      if (error instanceof LayoutError) throw error
      throw new LayoutError(`Could not reach ${chain.name} to check the token, try again shortly`, 503)
    })
    if (!answers) throw new LayoutError(`That address isn’t a token on ${chain.name}`)
    gate = { chain: chain.id, token, name: name || null }
  }

  try {
    const [[{ n: upcoming }]] = await db.execute('SELECT COUNT(*) AS n FROM island_events WHERE host_address = ? AND cancelled_at IS NULL AND ends_at > ?', [host, at])
    if (Number(upcoming) >= EVENT_MAX_PER_HOST) throw new LayoutError(`You can have up to ${EVENT_MAX_PER_HOST} events coming up at once`, 409)
    const [[clash]] = await db.execute(
      'SELECT title FROM island_events WHERE plot_id = ? AND cancelled_at IS NULL AND starts_at < ? AND ends_at > ? LIMIT 1',
      [plot.id, endsAt, Math.max(startsAt, at)],
    )
    if (clash) throw new LayoutError(`“${clash.title}” is on this island then. Pick another time.`, 409)

    const [created] = await db.execute(
      `INSERT INTO island_events (plot_id, host_address, kind, title, about, starts_at, ends_at, access, gate_chain, gate_token, gate_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [plot.id, host, kind.id, title, about, Math.max(startsAt, at), endsAt, access, gate?.chain ?? null, gate?.token ?? null, gate?.name ?? null, at],
    )
    const id = Number(created.insertId)
    // The host is going to their own event
    await db.execute('INSERT IGNORE INTO island_event_rsvps (event_id, wallet_address, created_at) VALUES (?, ?, ?)', [id, host, at])
    if (invites.length) {
      await db.query('INSERT IGNORE INTO island_event_invites (event_id, wallet_address) VALUES ?', [invites.map((invitee) => [id, invitee])])
      const when = `${utcTime.format(Math.max(startsAt, at) * 1000)} UTC`
      for (const to of invites) {
        await notify(db, {
          to,
          from: host,
          type: 'island_event_invite',
          title: 'You’re invited on Hup Island',
          message: `You’re invited to ${title} on island #${plot.id}, ${when}.`,
          plot: plot.id,
          data: { event: id, plot: plot.id },
        })
      }
    }
    return { id }
  } catch (error) {
    throw eventTablesMissing(error) ?? error
  }
}

/** Calls off an event its host made; everyone else going hears. */
export async function cancelEvent(db, wallet, id) {
  const host = normalizeAddress(wallet)
  const at = now()
  try {
    const [[row]] = await db.execute('SELECT * FROM island_events WHERE id = ?', [Number(id)])
    if (!row || row.host_address !== host) throw new LayoutError('Only its host can call off an event', 403)
    if (row.cancelled_at) return { id: Number(row.id) }
    if (Number(row.ends_at) <= at) throw new LayoutError('That event is already over', 409)
    await db.execute('UPDATE island_events SET cancelled_at = ? WHERE id = ?', [at, row.id])
    const [going] = await db.execute('SELECT wallet_address FROM island_event_rsvps WHERE event_id = ? AND wallet_address <> ?', [row.id, host])
    for (const { wallet_address: to } of going) {
      await notify(db, {
        to,
        from: host,
        type: 'island_event_cancelled',
        title: 'An island event was called off',
        message: `${row.title} on island #${row.plot_id} was called off by its host.`,
        plot: row.plot_id,
        data: { event: Number(row.id), plot: Number(row.plot_id) },
      })
    }
    return { id: Number(row.id) }
  } catch (error) {
    throw eventTablesMissing(error) ?? error
  }
}

/** Says `wallet` is going to an event (`going`), if they can come, or isn't any more. */
export async function rsvpEvent(db, wallet, id, going) {
  const who = normalizeAddress(wallet)
  try {
    const [[row]] = await db.execute('SELECT * FROM island_events WHERE id = ?', [Number(id)])
    if (!row || row.cancelled_at) throw new LayoutError('That event isn’t on any more', 404)
    if (Number(row.ends_at) <= now()) throw new LayoutError('That event is over', 409)
    if (!going) {
      if (row.host_address === who) throw new LayoutError('You’re hosting this one', 409)
      await db.execute('DELETE FROM island_event_rsvps WHERE event_id = ? AND wallet_address = ?', [row.id, who])
      return { id: Number(row.id), going: false }
    }
    const event = shape(row)
    if (!(await canAttend(db, event, who))) {
      throw new LayoutError(event.access === 'invite' ? 'This event is invite only' : `This event is for holders of ${event.gate?.name || 'its token'}`, 403)
    }
    await db.execute('INSERT IGNORE INTO island_event_rsvps (event_id, wallet_address, created_at) VALUES (?, ?, ?)', [row.id, who, now()])
    return { id: Number(row.id), going: true }
  } catch (error) {
    throw eventTablesMissing(error) ?? error
  }
}
