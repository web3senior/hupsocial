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
// Protocol (JSON): client → { t: 'hello', token?, guest? }, { t: 'move', x, y, z, f, m }
//                  server → { t: 'welcome', you, people }, { t: 'people', list }, { t: 'gone', id }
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

function remove(id) {
  if (!people.delete(id)) return
  for (const client of clients) send(client, { t: 'gone', id })
}

/** The wallet behind a chat sign-in token, asked of the site; null when it isn't one. */
async function walletFor(token) {
  if (typeof token !== 'string' || !token || token.length > 2048) return null
  try {
    const response = await fetch(`${SITE}/api/v1/chat/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    const data = await response.json()
    return typeof data?.address === 'string' && /^0x[0-9a-f]{40}$/i.test(data.address) ? data.address.toLowerCase() : null
  } catch {
    return null
  }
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
    people.set(client.id, { id: client.id, wallet: client.wallet, x: round(message.x), y: round(message.y), z: round(message.z), f: round(message.f), m: Boolean(message.m), s: message.s === 1 || message.s === 2 ? message.s : 0, at: now })
    dirty = true
  }
}

wss.on('connection', (socket, request) => {
  if (!ORIGINS.has(String(request.headers.origin || '').replace(/\/$/, '')) || clients.size >= MAX_CLIENTS) {
    socket.close(1008, 'not allowed')
    return
  }
  const client = { socket, id: null, wallet: null, greeted: false, window: 0, moves: 0, alive: true }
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
