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
// Protocol (JSON): client → { t: 'hello', token?, guest? }, { t: 'move', x, y, z, f, m },
//                           { t: 'emote', e }, { t: 'say', text }
//                  server → { t: 'welcome', you, people }, { t: 'people', list }, { t: 'gone', id },
//                           { t: 'emote', id, e }, { t: 'say', id, text }
// Run: node server/islandPresence.mjs (pnpm island-presence)

import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'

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
const MAX_CLIENTS = 600
const MOVES_PER_SECOND = 14
// The walkable world reaches 175 m from the middle; anything far past it is junk
const FAR = 400
// The emotes a walker can play (the client draws them); anything else is dropped
const EMOTES = new Set(['wave', 'dance', 'cheer', 'heart', 'laugh', 'thumbs'])
const EMOTE_GAP_MS = 1200
// Speech: short lines, a few at a time
const SAY_MAX = 100
const SAY_GAP_MS = 1500
const SAY_BURST = 5
const SAY_BURST_MS = 20_000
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
let dirty = false

const send = (client, message) => {
  if (client.socket.readyState === 1) client.socket.send(JSON.stringify(message))
}
const listOf = () => [...people.values()].map(({ id, wallet, x, y, z, f, m }) => ({ id, wallet, x, y, z, f, m }))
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

function remove(id) {
  if (!people.delete(id)) return
  for (const client of clients) send(client, { t: 'gone', id })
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
    send(client, { t: 'welcome', you: { id: client.id, wallet }, people: listOf().filter((person) => person.id !== client.id) })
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
  // Only someone standing on the island emotes or talks
  if (!client.id || !people.has(client.id)) return
  const now = Date.now()
  if (message.t === 'emote') {
    if (!EMOTES.has(message.e) || now - client.emotedAt < EMOTE_GAP_MS) return
    client.emotedAt = now
    relay(client.id, { t: 'emote', id: client.id, e: message.e })
    return
  }
  if (message.t === 'say') {
    if (!client.wallet || now - client.saidAt < SAY_GAP_MS) return
    client.said = client.said.filter((at) => now - at < SAY_BURST_MS)
    if (client.said.length >= SAY_BURST) return
    const text = cleanLine(message.text)
    if (!text) return
    client.saidAt = now
    client.said.push(now)
    relay(client.id, { t: 'say', id: client.id, text })
  }
}

wss.on('connection', (socket, request) => {
  if (!ORIGINS.has(String(request.headers.origin || '').replace(/\/$/, '')) || clients.size >= MAX_CLIENTS) {
    socket.close(1008, 'not allowed')
    return
  }
  const client = { socket, id: null, wallet: null, greeted: false, window: 0, moves: 0, alive: true, emotedAt: 0, saidAt: 0, said: [] }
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
    // Someone with two tabs open stays until their last one closes
    if (client.id && ![...clients].some((other) => other.id === client.id)) remove(client.id)
  })
})

// Positions go out ten times a second, only when someone moved; walkers idle a minute time out
setInterval(() => {
  const now = Date.now()
  for (const person of people.values()) if (now - person.at > IDLE_MS) remove(person.id)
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
