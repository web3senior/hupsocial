// Hup Island live presence: everyone on the island sees everyone else walking. One small WebSocket
// process beside the Next app (port ISLAND_PRESENCE_PORT, default 3012, path /island-ws), run by
// PM2 in production behind the site's proxy. Positions live in memory only, nothing is stored.
//
// Identity: a visitor may send the chat sign-in token they already hold (lib/chatApi); the server
// checks it with the site (GET /api/v1/chat/me) and shows them under their wallet, so nobody can
// walk around as someone else. Without a token they still walk, as a nameless islander.
//
// One person is one walker, however many tabs or devices they have open: a signed-in wallet is
// w:<wallet>, a visitor without one is g:<their browser's id> (sent as `guest`). Any of their tabs
// moves it (the one being walked in), and it leaves when their last connection closes.
//
// Emotes and speech bubbles are passed on to everyone else as they come and never kept. Anyone may
// emote; only a signed-in wallet may talk, so every line on the island has an accountable name.
//
// Away: a walker shows as away (`a: 1` in the list) while they say so (`away` in hello, or
// `away`: kept for the visit, the latest choice of any of their tabs winning) or while none of their
// tabs is in front (`visible` in hello, then `tab`). Nobody is hidden: an away walker stays where
// they left off, and may stand there half an hour before timing out instead of a minute.
//
// Girl or boy: a walker may choose the figure they walk as (`gender` in hello, or `look`). It goes
// out with their position (`b`), left out for anyone who hasn't chosen (their id picks for them).
// Like away, it belongs to the person: the latest choice wins and every connection hears it (`you`).
// Their own look (skin, hair, outfit; components/island/islanderFigure's style text) travels the
// same way: `style` in hello or `look`, out with their position as `st`.
//
// Coco the island dog lives here too (islandDog.mjs): one brain everyone shares. Where he is and
// what he's doing go out as `dog` whenever it changes (on its own, so a moving dog doesn't resend
// everyone's positions). Anyone standing on the island may pet him or throw his ball; a signed-in
// walker may also give him treats, and he hears what's said near him and answers in a bubble of his
// own (`say` and `emote` with id 'dog'). How each person stands with him comes to them alone
// (`dogyou`), and so does why he couldn't do what they asked (`dognote`).
//
// Protocol (JSON): client → { t: 'hello', token?, guest?, away?, visible?, gender? }, { t: 'move', x, y, z, f, m },
//                           { t: 'emote', e }, { t: 'say', text }, { t: 'away', on }, { t: 'tab', visible },
//                           { t: 'look', gender?, style? }, { t: 'pet' }, { t: 'throw' }, { t: 'treat' }, { t: 'fed' }
//                  server → { t: 'welcome', you, people, dog, diary, bowl }, { t: 'people', list }, { t: 'gone', id },
//                           { t: 'emote', id, e }, { t: 'say', id, text }, { t: 'you', away, gender, style },
//                           { t: 'dog', d: { x, z, f, a, c?, ball?, l?, j, e, h } }, { t: 'ball', by, from, to },
//                           { t: 'dogyou', name, affection, hearts, pets, fetches, treats, talks, notes, treatsLeft, met },
//                           { t: 'dognote', text }, { t: 'diary', day, entry }, { t: 'bowl', usd, level, chatsLeft }
// Run: node server/islandPresence.mjs (pnpm island-presence)

import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { createDog } from './islandDog.mjs'

// The same settings files as the site; variables already set win
for (const file of ['.env.production.local', '.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}

const PORT = Number(process.env.ISLAND_PRESENCE_PORT || 3012)
// Where the site answers, for checking sign-in tokens (the same machine in production)
const SITE = (process.env.ISLAND_SITE_ORIGIN || 'http://127.0.0.1:3000').replace(/\/$/, '')
const dev = process.env.NODE_ENV !== 'production'
// Pages allowed to connect: the site's own origin, and the dev server's
const ORIGINS = new Set(
  [process.env.ISLAND_APP_ORIGIN, process.env.NEXT_PUBLIC_BASE_URL, ...(dev ? ['http://localhost:3000', 'https://localhost:3000'] : [])]
    .filter(Boolean)
    .map((origin) => origin.replace(/\/$/, '')),
)

const TICK_MS = 100
const IDLE_MS = 60_000
// An away walker stands still on purpose (or their tab is in the background): they wait longer
const AWAY_IDLE_MS = 30 * 60_000
const MAX_CLIENTS = 600
const MOVES_PER_SECOND = 14
// The walkable world reaches 175 m from the middle; anything far past it is junk
const FAR = 400
// The emotes a walker can play (the client draws them); anything else is dropped
const EMOTES = new Set(['wave', 'dance', 'cheer', 'hug', 'heart', 'laugh', 'thumbs', 'sunbathe'])
const EMOTE_GAP_MS = 1200
// Speech: short lines, a few at a time
const SAY_MAX = 100
const SAY_GAP_MS = 1500
const SAY_BURST = 5
const SAY_BURST_MS = 20_000
// Going away and back, or switching figure: at most twice a second, so flicking either can't
// flood everyone with figures to rebuild
const AWAY_GAP_MS = 500
const LOOK_GAP_MS = 500
// The figures a walker may choose (the client draws them)
const GENDERS = new Set(['girl', 'boy'])
// A look: short key=value pairs (islanderFigure's STYLE_PATTERN); '' clears it
const STYLE = /^([a-z]=[a-zA-Z0-9]{1,10};?){0,8}$/
const validStyle = (style) => typeof style === 'string' && style.length <= 120 && STYLE.test(style)
// Control and direction-override characters: nothing to draw, and a way to scramble the line
// eslint-disable-next-line no-control-regex
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g

const http = createServer((request, response) => {
  // A plain GET is a health check
  response.writeHead(200, { 'Content-Type': 'text/plain' })
  response.end(`island presence: ${people.size} walking\n`)
})
const wss = new WebSocketServer({ server: http, path: '/island-ws', maxPayload: 2048 })

const clients = new Set()
/** Everyone walking, by person: w:<wallet>, or g:<browser id> for an islander without a wallet. */
const people = new Map()
/** The people who said they're away (by the same id), for as long as any connection of theirs is open. */
const away = new Set()
/** The figure each person chose (by the same id), for as long as any connection of theirs is open. */
const genders = new Map()
/** The look each person chose, likewise. */
const styles = new Map()
let dirty = false

const send = (client, message) => {
  if (client.socket.readyState === 1) client.socket.send(JSON.stringify(message))
}
/** Who shows as away right now: by their own say, or with none of their tabs in front. */
const awayNow = () => {
  const looking = new Set()
  for (const client of clients) if (client.id && client.visible) looking.add(client.id)
  return (id) => away.has(id) || !looking.has(id)
}
/** Everyone walking, as the others see them: where, which figure, and whether they're away. */
const listOf = () => {
  const isAway = awayNow()
  return [...people.values()].map(({ id, wallet, x, y, z, f, m }) => ({ id, wallet, x, y, z, f, m, b: genders.get(id), st: styles.get(id) || undefined, a: isAway(id) ? 1 : undefined }))
}
const finite = (value, max) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max
const round = (value) => Math.round(value * 100) / 100

/** Passes a message on to every connection but the sender's own walker (its other tabs play it themselves). */
const relay = (from, message) => {
  for (const client of clients) if (client.id && client.id !== from) send(client, message)
}

/** A line as it may be shown: printable, single-spaced, cut to length; empty when nothing is left. */
const cleanLine = (text) =>
  typeof text === 'string'
    ? text.replace(UNPRINTABLE, ' ').replace(/\s+/g, ' ').trim().slice(0, SAY_MAX)
    : ''

/** Takes a walker off the island, and tells everyone. */
function remove(id) {
  if (!people.delete(id)) return
  for (const client of clients) send(client, { t: 'gone', id })
}

/** Every open connection of one person. */
const connectionsOf = (id) => [...clients].filter((client) => client.id === id)

/** Coco: told to everyone on the island, or to one person's connections. */
const dog = createDog({
  people,
  awayNow,
  cleanLine,
  broadcast: (message) => {
    for (const client of clients) if (client.id) send(client, message)
  },
  tell: (id, message) => {
    for (const client of connectionsOf(id)) send(client, message)
  },
})

/** Tells every connection of one person how they stand: away by their say or not, and their figure. */
const tellSelf = (id) => {
  for (const client of connectionsOf(id)) send(client, { t: 'you', away: away.has(id), gender: genders.get(id) ?? null, style: styles.get(id) ?? null })
}

/** Marks a person away by their own say, or back; the others see it with the next round of positions. */
function setAway(id, on) {
  if (on !== away.has(id)) {
    if (on) away.add(id)
    else away.delete(id)
    if (people.has(id)) dirty = true
  }
  tellSelf(id)
}

/** Sets the figure a person walks as; the others see it with the next round of positions. */
function setGender(id, gender) {
  if (genders.get(id) !== gender) {
    genders.set(id, gender)
    if (people.has(id)) dirty = true
  }
  tellSelf(id)
}

/** Sets the look a person chose ('' for none); the others see it with the next round of positions. */
function setStyle(id, style) {
  if ((styles.get(id) ?? '') !== style) {
    if (style) styles.set(id, style)
    else styles.delete(id)
    if (people.has(id)) dirty = true
  }
  tellSelf(id)
}

/**
 * The wallet behind a chat sign-in token, asked of the site; null when it isn't one. A site that
 * is slow or down (a dev server compiling the route, a restart) is asked again a couple of times,
 * so a good token isn't turned into a nameless islander who then can't talk.
 */
async function walletFor(token) {
  if (typeof token !== 'string' || !token || token.length > 2048) return null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(`${SITE}/api/v1/chat/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) })
      // The site's answer about the token itself is final
      if (response.status === 401 || response.status === 403) return null
      if (response.ok) {
        const data = await response.json()
        return typeof data?.address === 'string' && /^0x[0-9a-f]{40}$/i.test(data.address) ? data.address.toLowerCase() : null
      }
    } catch {
      /* slow or unreachable: try again */
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
  }
  console.warn('[island-presence] could not check a sign-in token with', SITE)
  return null
}

async function handle(client, message) {
  if (message.t === 'hello') {
    if (client.greeted) return
    client.greeted = true
    const wallet = await walletFor(message.token)
    client.wallet = wallet
    // One walker per person: their wallet, or the id their browser keeps (a fresh one if it sent none)
    const guest = typeof message.guest === 'string' && /^[a-z0-9]{8,32}$/.test(message.guest) ? message.guest : randomBytes(6).toString('hex')
    client.id = wallet ? `w:${wallet}` : `g:${guest}`
    client.visible = message.visible !== false
    // Away or not as this tab has it: the latest word, so it holds for the person's other tabs too
    // (a new tab says not away: whoever opens one is back)
    const gone = message.away === true
    if (gone !== away.has(client.id)) setAway(client.id, gone)
    // A figure this browser chose is the latest too; with none, the one their other tabs chose holds
    if (GENDERS.has(message.gender) && message.gender !== genders.get(client.id)) setGender(client.id, message.gender)
    if (validStyle(message.style) && message.style !== (styles.get(client.id) ?? '')) setStyle(client.id, message.style)
    send(client, {
      t: 'welcome',
      you: { id: client.id, wallet, away: gone, gender: genders.get(client.id) ?? null, style: styles.get(client.id) ?? null },
      people: listOf().filter((person) => person.id !== client.id),
      dog: dog.snapshot(),
      diary: dog.diary(),
      bowl: dog.bowl(),
    })
    dog.welcome({ id: client.id, wallet })
    return
  }
  if (message.t === 'look') {
    if (!client.id) return
    const now = Date.now()
    const gender = GENDERS.has(message.gender) ? message.gender : null
    const style = validStyle(message.style) ? message.style : null
    if (now - client.lookedAt < LOOK_GAP_MS || (!gender && style === null)) {
      tellSelf(client.id)
      return
    }
    client.lookedAt = now
    if (gender) setGender(client.id, gender)
    if (style !== null) setStyle(client.id, style)
    return
  }
  if (message.t === 'away') {
    if (!client.id) return
    const now = Date.now()
    // Too soon after the last change: nothing changes, but the switch is told how things stand
    if (now - client.awayAt < AWAY_GAP_MS || typeof message.on !== 'boolean') {
      tellSelf(client.id)
      return
    }
    client.awayAt = now
    setAway(client.id, message.on)
    return
  }
  if (message.t === 'tab') {
    if (!client.id || typeof message.visible !== 'boolean' || message.visible === client.visible) return
    client.visible = message.visible
    if (people.has(client.id)) dirty = true
    return
  }
  if (message.t === 'move') {
    if (!client.id) return
    const now = Date.now()
    if (now - client.window >= 1000) {
      client.window = now
      client.moves = 0
    }
    if (++client.moves > MOVES_PER_SECOND) return
    if (!finite(message.x, FAR) || !finite(message.z, FAR) || !finite(message.y, 60) || !finite(message.f, 100)) return
    people.set(client.id, { id: client.id, wallet: client.wallet, x: round(message.x), y: round(message.y), z: round(message.z), f: round(message.f), m: Boolean(message.m), at: now })
    dirty = true
    return
  }
  // Someone fed Coco (a treat pack the site has counted): she reads her bowl again and thanks them
  if (message.t === 'fed') {
    if (!client.id || Date.now() - (client.fedAt ?? 0) < 5000) return
    client.fedAt = Date.now()
    dog.fed({ id: client.id, wallet: client.wallet })
    return
  }
  // Only someone standing on the island emotes or talks
  if (!client.id || !people.has(client.id)) return
  const now = Date.now()
  if (message.t === 'emote') {
    if (!EMOTES.has(message.e) || now - client.emotedAt < EMOTE_GAP_MS) return
    client.emotedAt = now
    relay(client.id, { t: 'emote', id: client.id, e: message.e })
    return
  }
  // Coco: he keeps his own gaps between pats, throws and treats for each person
  if (message.t === 'pet') return dog.pet(people.get(client.id), now)
  if (message.t === 'throw') return dog.throwBall(people.get(client.id), now)
  if (message.t === 'treat') return dog.treat(people.get(client.id), now)
  if (message.t === 'say') {
    if (!client.wallet || now - client.saidAt < SAY_GAP_MS) return
    client.said = client.said.filter((at) => now - at < SAY_BURST_MS)
    if (client.said.length >= SAY_BURST) return
    const text = cleanLine(message.text)
    if (!text) return
    client.saidAt = now
    client.said.push(now)
    relay(client.id, { t: 'say', id: client.id, text })
    dog.heard(people.get(client.id), text, now)
  }
}

wss.on('connection', (socket, request) => {
  if (!ORIGINS.has(String(request.headers.origin || '').replace(/\/$/, '')) || clients.size >= MAX_CLIENTS) {
    socket.close(1008, 'not allowed')
    return
  }
  const client = { socket, id: null, wallet: null, greeted: false, window: 0, moves: 0, alive: true, emotedAt: 0, saidAt: 0, said: [], awayAt: 0, lookedAt: 0, visible: true }
  clients.add(client)
  socket.on('pong', () => {
    client.alive = true
  })
  socket.on('message', (data) => {
    let message
    try {
      message = JSON.parse(String(data))
    } catch {
      return
    }
    handle(client, message).catch((error) => console.error('[island-presence]', error))
  })
  socket.on('close', () => {
    clients.delete(client)
    // Someone with two tabs open stays until their last one closes (perhaps away now); their
    // choices go with them
    if (!client.id) return
    if (!connectionsOf(client.id).length) {
      remove(client.id)
      away.delete(client.id)
      genders.delete(client.id)
      styles.delete(client.id)
      dog.left(client.id)
    } else if (people.has(client.id)) {
      dirty = true
    }
  })
})

// Positions go out ten times a second, only when something changed; walkers idle a minute time
// out, away ones half an hour. Coco moves on with the same beat
setInterval(() => {
  const now = Date.now()
  const isAway = awayNow()
  for (const person of people.values()) if (now - person.at > (isAway(person.id) ? AWAY_IDLE_MS : IDLE_MS)) remove(person.id)
  dog.tick(now)
  if (!dirty) return
  dirty = false
  const list = listOf()
  for (const client of clients) if (client.id) send(client, { t: 'people', list })
}, TICK_MS)

// Dead connections are dropped
setInterval(() => {
  for (const client of clients) {
    if (!client.alive) {
      client.socket.terminate()
      continue
    }
    client.alive = false
    client.socket.ping()
  }
}, 30_000)

http.listen(PORT, () => console.log(`[island-presence] listening on ${PORT}, site ${SITE}`))

// Stopping (PM2 restarts, Ctrl+C): what Coco learned since the last save is saved first
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    dog
      .flush()
      .catch((error) => console.error('[island-presence]', error))
      .finally(() => process.exit(0))
  })
}
