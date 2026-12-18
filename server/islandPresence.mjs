// Hup Island live presence: everyone on the island sees everyone else walking. One small WebSocket
// process beside the Next app (port ISLAND_PRESENCE_PORT, default 3012, path /island-ws), run by
// PM2 in production behind the site's proxy. Positions live in memory only; the one thing stored is
// how each signed-in walker looks (island_looks), so their look follows their wallet.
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
// same way: `style` in hello or `look`, out with their position as `st`. A signed-in walker's figure
// and look are saved under their wallet (island_looks) and read back on hello, so they follow them to
// every device: what's saved wins over the browser's copy, which only fills in what was never saved
// (looks chosen before they were saved). A walker without a wallet keeps theirs in their browser.
//
// People's own pets from Penny's pet shop live here too (islandPets.mjs), a brain each: what each is
// goes out as `petsin` when it comes onto the island (and when its owner renames it), where it is and
// what it's doing as `pets` (only those that changed), and `petsout` when it leaves. They talk and
// emote with the same `say` and `emote` messages as everyone (ids pet:<number>). Anyone standing on
// the island may pet one, throw its ball or (signed in) give it treats; only its owner commands it
// from its card and changes its name, its own address, its home island and the rest. A line said
// on the island goes first to a pet called by name, or to the speaker's own pets beside them.
//
// The island's regulars live here as well (islandLocals.mjs): Mara, Kai and Juno, a brain each.
// Where they are and what they're doing go out as `locals` whenever it changes; they greet, chat
// and emote with the same `say` and `emote` messages as everyone (ids npc:<name>), and how each
// person stands with them comes to that person alone (`localsyou`). A line said on the island is
// answered by one listener at most: a pet called by name or its owner's beside them, else a regular
// called by name, already chatting with the speaker or alone near them.
//
// The Hup Club's decks live here too (islandClub.mjs): who's DJing, who's in line, and what's
// playing go out as `club` whenever they change; `deck` messages take, leave and play the decks.
//
// Magic mushrooms (components/island/mushroomWorld): anyone standing at a meadow patch may eat one
// (`shroom`). The server checks they're really there, that the patch hasn't been eaten bare for them
// and that they're not still under the last one, then rolls what it does (magic or poison) and tells
// everyone (`shroom`, with the patch, so the eater knows it's bare for them now). While it lasts it
// rides along in the list (`fx`, `fs` its seconds left), so anyone arriving meanwhile sees it too.
// Why they couldn't eat comes to them alone (`shroomnote`).
//
// Protocol (JSON): client → { t: 'hello', token?, guest?, away?, visible?, gender?, adult? }, { t: 'adult', on }, { t: 'move', x, y, z, f, m, v? },
//                           { t: 'emote', e }, { t: 'say', text }, { t: 'away', on }, { t: 'tab', visible },
//                           { t: 'away', on, note? }, { t: 'knock' | 'leave' | 'tape' | … } (islandMachine.mjs),
//                           { t: 'look', gender?, style? }, { t: 'shroom' },
//                           { t: 'deck', a, ... } (islandClub.mjs), { t: 'drank' } (a drink bought at the club's bar), { t: 'usedrink', d } (which of yours is on), { t: 'kiss', id } (one of the club's own),
//                           { t: 'petpet' | 'petthrow' | 'pettreat' | 'petlook', id }, { t: 'petcmd', id, c }, { t: 'petset', id, name?, profile?, home?, out?, chatAll? },
//                           { t: 'petsync' } (you bought a pet), { t: 'petfed', id } (you bought a pet food)
//                  server → { t: 'welcome', you, people, locals, club, pets }, { t: 'club', c }, { t: 'decknote', text }, { t: 'people', list }, { t: 'gone', id },
//                           { t: 'emote', id, e }, { t: 'say', id, text }, { t: 'you', away, gender, style },
//                           { t: 'shroom', id, e, s, p, r }, { t: 'shroomnote', text }, { t: 'drink', id, d, s }, { t: 'drinks', list: [{ d, s }] } (yours), (people carry fx/fs, dk/ds too),
//                           { t: 'locals', list: [{ id, x, z, f, a }] }, { t: 'localsyou', list: [{ id, name, affection, hearts, talks, notes, met }] },
//                           { t: 'petsin', list: [{ id, o, b, n, s, p?, h? }] }, { t: 'pets', list: [{ id, x, z, f, a, c?, ball?, l?, j }] }, { t: 'petsout', ids },
//                           { t: 'petball', id, by, from, to }, { t: 'petyou', id, owner, hearts, ... }, { t: 'petnote', text }, { t: 'mypets', list, plots }
// Run: node server/islandPresence.mjs (pnpm island-presence)

import { randomBytes, randomInt } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { createPets } from './islandPets.mjs'
import { MACHINE_MESSAGES, createMachine } from './islandMachine.mjs'
import { createLocals } from './islandLocals.mjs'
import { createClub } from './islandClub.mjs'
import { findDrink } from '../src/config/islandClubBar.js'
import { MUSHROOM_WEIGHT, PATCH_REGROW_SECONDS, effectForRoll, patchAt } from '../src/components/island/mushroomWorld.js'
import { keepOwned, wearSlotOf } from '../src/config/islandWardrobe.js'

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
const EMOTES = new Set(['wave', 'dance', 'cheer', 'hug', 'heart', 'laugh', 'thumbs', 'sunbathe', 'angry', 'cry', 'thumbsdown', 'facepalm'])
// One kiss for the club's own every this often
const KISS_GAP_MS = 8000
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
// Mushrooms: the server's idea of where you stand is a moment behind yours, so it allows a little more
// reach; a swimmer can't reach the meadow; asking too often is ignored
const SHROOM_SLACK = 1
const SHROOM_GAP_MS = 1000
// The figures a walker may choose (the client draws them)
const GENDERS = new Set(['girl', 'boy'])
// A look: short key=value pairs (islanderFigure's STYLE_PATTERN and STYLE_MAX); '' clears it
const STYLE = /^([a-z]=[a-zA-Z0-9]{1,10};?){0,17}$/
const validStyle = (style) => typeof style === 'string' && style.length <= 240 && STYLE.test(style)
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
/** The look each person chose, likewise ('' once they reset it to the one their id picks). */
const styles = new Map()
/** Each signed-in person's saved figure and look, read once while any connection of theirs is open. */
const looksRead = new Map()
/** Each signed-in person's latest save, so their saves land in the order they were made. */
const looksSaving = new Map()
/** The mushroom each person is under now: { e, until } (ms), by the same id; gone when it wears off. */
const effects = new Map()
/** What each away person's answering machine says to whoever stops by (their away greeting), by id. */
const awayNotes = new Map()
// Longest away greeting, in characters
const AWAY_NOTE_MAX = 80
/** The Hup Club drink each signed-in person has running: { d, until } (ms), by id; gone when it runs out. */
const drinks = new Map()
/**
 * Which patches each person ate bare, and when they regrow: id → Map(patch → ms). Kept past their
 * leaving (pruned as patches regrow), so coming back doesn't regrow them early.
 */
const eaten = new Map()
let dirty = false

const unix = () => Math.floor(Date.now() / 1000)
/** The wallet behind a person's id; null for an islander without one. */
const walletOf = (id) => (id.startsWith('w:') ? id.slice(2) : null)

/**
 * The database pool (the site's own), opened on first use, once the settings files are loaded;
 * null when there's none. One promise for every caller, so none sees "no pool" while it opens.
 */
let pool = null
const database = () =>
  (pool ??= import('../src/lib/db.js')
    .then((loaded) => loaded.default)
    .catch((error) => {
      console.warn('[island-presence] no database: looks are kept for this run only', error.message)
      return null
    }))

/**
 * A wallet's saved figure and look: { gender, style } (each null when never chosen), or null when
 * the database couldn't be asked.
 */
async function readLook(wallet) {
  const db = await database()
  if (!db) return null
  try {
    const [rows] = await db.query('SELECT gender, style FROM island_looks WHERE wallet_address = ?', [wallet])
    const row = rows[0]
    return {
      gender: GENDERS.has(row?.gender) ? row.gender : null,
      style: row?.style === '' || validStyle(row?.style) ? row.style : null,
    }
  } catch (error) {
    console.warn('[island-presence] could not read a look', error.message)
    return null
  }
}

/** Whether a look wears anything from the wardrobe (config/islandWardrobe.js's slots). */
const wearsAnything = (style) => typeof style === 'string' && style.split(';').some((part) => wearSlotOf(part.split('=')[0]))

/**
 * A look with every wardrobe item its walker doesn't own taken off, asked of island_wardrobe each
 * time so something just bought can go on at once. A walker without a wallet owns nothing; a
 * database that can't be asked takes everything off rather than let anyone wear what isn't theirs.
 */
async function wearable(wallet, style) {
  if (!wearsAnything(style)) return style
  let owned = new Set()
  const db = wallet ? await database() : null
  if (db) {
    try {
      const [rows] = await db.query('SELECT item_id FROM island_wardrobe WHERE wallet_address = ?', [wallet])
      owned = new Set(rows.map((row) => row.item_id))
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') console.warn('[island-presence] could not read a wardrobe', error.message)
    }
  }
  return keepOwned(style, owned)
}

/**
 * Saves a signed-in person's figure and look as they stand now. A null column keeps what's saved,
 * so a figure or look this run doesn't know (its read failed) is never wiped.
 */
function saveLook(id) {
  const wallet = walletOf(id)
  if (!wallet) return
  const row = [wallet, genders.get(id) ?? null, styles.get(id) ?? null, unix()]
  const saving = (looksSaving.get(id) ?? Promise.resolve()).then(async () => {
    const db = await database()
    if (!db) return
    try {
      await db.query(
        `INSERT INTO island_looks (wallet_address, gender, style, updated_at) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE gender = COALESCE(VALUES(gender), gender), style = COALESCE(VALUES(style), style), updated_at = VALUES(updated_at)`,
        row,
      )
    } catch (error) {
      console.warn('[island-presence] could not save a look', error.message)
    }
  })
  looksSaving.set(id, saving)
  saving.finally(() => {
    if (looksSaving.get(id) === saving) looksSaving.delete(id)
  })
}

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
  const now = Date.now()
  return [...people.values()].map(({ id, wallet, x, y, z, f, m, v }) => {
    const effect = effects.get(id)
    const drink = drinks.get(id)
    const gone = isAway(id)
    return { id, wallet, x, y, z, f, m, v, b: genders.get(id), st: styles.get(id) || undefined, a: gone ? 1 : undefined, an: gone ? awayNotes.get(id) : undefined, fx: effect?.e, fs: effect ? Math.ceil((effect.until - now) / 1000) : undefined, dk: drink?.d, ds: drink ? Math.ceil((drink.until - now) / 1000) : undefined }
  })
}
const finite = (value, max) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max
const round = (value) => Math.round(value * 100) / 100
// A vessel someone's in (`v` on a move: 'row' for the rowboat), any short plain id; drawn by the client
const VESSEL = /^[a-z0-9]{1,12}$/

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

/** Told to everyone on the island. */
const toEveryone = (message) => {
  for (const client of clients) if (client.id) send(client, message)
}
/** Told only to the connections that said they're 18+ (adult talk from the club's host). */
const toAdults = (message) => {
  for (const client of clients) if (client.id && client.adult) send(client, message)
}
/** Whether any of one person's connections said they're 18+. */
const isAdult = (id) => connectionsOf(id).some((client) => client.adult)
/** Told to one person's connections. */
const toPerson = (id, message) => {
  for (const client of connectionsOf(id)) send(client, message)
}

/** The island's regulars. */
const locals = createLocals({ people, awayNow, cleanLine, broadcast: toEveryone, tell: toPerson, toAdults, isAdult, drinkOf: (id) => (drinks.get(id)?.until > Date.now() ? drinks.get(id).d : null) })
/** People's own pets. */
const pets = createPets({ people, awayNow, cleanLine, broadcast: toEveryone, tell: toPerson })
/** The answering machine: messages left for people while they're away. */
const machine = createMachine({ database, people, isAway: (id) => awayNow()(id), connectionsOf, tell: toPerson, cleanLine })
/** The Hup Club's decks: who's DJing and what they're playing. */
const club = createClub({ people, broadcast: toEveryone, tell: toPerson })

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

/**
 * Sets the figure a person walks as; the others see it with the next round of positions. Saved
 * under a signed-in person's wallet unless `save` is false.
 */
function setGender(id, gender, save = true) {
  if (genders.get(id) !== gender) {
    genders.set(id, gender)
    if (people.has(id)) dirty = true
    if (save) saveLook(id)
  }
  tellSelf(id)
}

/** Sets the look a person chose ('' to reset it), likewise. */
function setStyle(id, style, save = true) {
  if (styles.get(id) !== style) {
    styles.set(id, style)
    if (people.has(id)) dirty = true
    if (save) saveLook(id)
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

/** Tells every connection of one person why they couldn't eat a mushroom. */
const shroomNote = (id, text) => {
  for (const client of connectionsOf(id)) send(client, { t: 'shroomnote', text })
}

/**
 * Someone eats a mushroom from the patch they stand at: refused (and told why) if there's none in
 * reach, they're swimming, they're still under the last one or this patch is bare for them;
 * otherwise what it does is rolled and everyone is told, the eater's other tabs too.
 */
function eatMushroom(client, now) {
  if (now - (client.shroomAt ?? 0) < SHROOM_GAP_MS) return
  client.shroomAt = now
  const id = client.id
  const person = people.get(id)
  const patch = patchAt(person.x, person.z, SHROOM_SLACK)
  if (patch < 0 || person.y < -0.5) return shroomNote(id, 'Stand right by a glowing patch to eat a mushroom')
  const current = effects.get(id)
  if (current && current.until > now) return shroomNote(id, 'You’re still feeling the last one. Wait for it to wear off')
  const bare = eaten.get(id)?.get(patch)
  if (bare && bare > now) return shroomNote(id, `You ate this patch bare. It regrows in ${Math.ceil((bare - now) / 60_000)} min, or find another one`)
  const effect = effectForRoll(randomInt(MUSHROOM_WEIGHT))
  const until = now + effect.seconds * 1000
  effects.set(id, { e: effect.id, until })
  if (!eaten.has(id)) eaten.set(id, new Map())
  eaten.get(id).set(patch, now + PATCH_REGROW_SECONDS * 1000)
  dirty = true
  for (const other of clients) if (other.id) send(other, { t: 'shroom', id, e: effect.id, s: effect.seconds, p: patch, r: PATCH_REGROW_SECONDS })
}

/**
 * Reads the drinks a signed-in person has running from the Hup Club's bar (island_club_drinks, which
 * the site fills when a purchase is confirmed: each runs its own time, side by side), tells them
 * which they have, and puts one on for everyone to see: `want` if they have it, else the one they
 * had on, else their latest.
 */
async function readDrink(id, want = null) {
  const wallet = walletOf(id)
  const db = wallet ? await database() : null
  if (!db) return
  try {
    const now = unix()
    const [rows] = await db.query('SELECT item_id, MAX(ends_at) AS ends_at, MAX(starts_at) AS latest FROM island_club_drinks WHERE wallet_address = ? AND starts_at <= ? AND ends_at > ? GROUP BY item_id ORDER BY latest DESC', [wallet, now, now])
    if (!connectionsOf(id).length) return
    const mine = rows.filter((row) => findDrink(row.item_id))
    toPerson(id, { t: 'drinks', list: mine.map((row) => ({ d: row.item_id, s: Number(row.ends_at) - now })) })
    const current = drinks.get(id)
    const row = mine.find((one) => one.item_id === want) ?? mine.find((one) => one.item_id === current?.d) ?? mine[0]
    if (!row) return
    const until = Number(row.ends_at) * 1000
    if (current?.d === row.item_id && current.until === until) return
    drinks.set(id, { d: row.item_id, until })
    if (people.has(id)) dirty = true
    toEveryone({ t: 'drink', id, d: row.item_id, s: Math.ceil((until - Date.now()) / 1000) })
  } catch (error) {
    // Before the bar's migration there's nothing to read
    if (error?.code !== 'ER_NO_SUCH_TABLE') console.warn('[island-presence] could not read a drink', error.message)
  }
}

/** Keeps the away greeting a tab sent with going away (or arriving away); none once they're back. */
function takeAwayNote(client, message) {
  if (!client.id) return
  const going = message.t === 'hello' ? message.away === true : message.on === true
  const note = going ? cleanLine(typeof message.note === 'string' ? message.note : '').slice(0, AWAY_NOTE_MAX) : ''
  if (note) awayNotes.set(client.id, note)
  else awayNotes.delete(client.id)
  if (people.has(client.id)) dirty = true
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
    // A signed-in person's saved look, read once for all their tabs; it fills in only what isn't
    // known yet, so a change made on a tab meanwhile stands
    let saved = null
    if (wallet) {
      if (!looksRead.has(client.id)) looksRead.set(client.id, readLook(wallet))
      saved = await looksRead.get(client.id)
      // Closed while reading: the close took everything of theirs away already
      if (!clients.has(client)) return
      if (saved?.gender && !genders.has(client.id)) genders.set(client.id, saved.gender)
      if (saved?.style != null && !styles.has(client.id)) styles.set(client.id, await wearable(wallet, saved.style))
      if (!clients.has(client)) return
    }
    client.visible = message.visible !== false
    takeAwayNote(client, message)
    client.adult = message.adult === true
    // Away or not as this tab has it: the latest word, so it holds for the person's other tabs too
    // (a new tab says not away: whoever opens one is back)
    const gone = message.away === true
    if (gone !== away.has(client.id)) setAway(client.id, gone)
    // A figure this browser chose: for a signed-in person, only where none is saved or chosen on
    // another tab (then saved, once the database could say so); without a wallet it's the latest
    const seed = saved !== null
    if (GENDERS.has(message.gender) && (wallet ? !genders.has(client.id) : message.gender !== genders.get(client.id))) setGender(client.id, message.gender, seed)
    if (validStyle(message.style) && (wallet ? !styles.has(client.id) : message.style !== (styles.get(client.id) ?? ''))) {
      const style = await wearable(wallet, message.style)
      if (!clients.has(client)) return
      setStyle(client.id, style, seed)
    }
    send(client, {
      t: 'welcome',
      you: { id: client.id, wallet, away: gone, gender: genders.get(client.id) ?? null, style: styles.get(client.id) ?? null },
      people: listOf().filter((person) => person.id !== client.id),
      locals: locals.snapshot(),
      club: club.snapshot(),
      pets: pets.snapshot(),
    })
    locals.welcome({ id: client.id, wallet })
    pets.welcome({ id: client.id, wallet })
    if (wallet) readDrink(client.id)
    machine.welcome({ wallet })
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
    if (style !== null) {
      // Anything worn that isn't theirs comes off before the others see it (and they're told)
      const kept = await wearable(client.wallet, style)
      if (!clients.has(client)) return
      setStyle(client.id, kept)
      if (kept !== style) tellSelf(client.id)
    }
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
    takeAwayNote(client, message)
    setAway(client.id, message.on)
    return
  }
  if (message.t === 'tab') {
    if (!client.id || typeof message.visible !== 'boolean' || message.visible === client.visible) return
    client.visible = message.visible
    // A tab sent to the back stops drawing mid-stride: whoever it moved has stopped, or they'd walk
    // on the spot for everyone and their pets would keep hurrying after them
    const walker = people.get(client.id)
    if (!message.visible && walker?.m) people.set(client.id, { ...walker, m: false })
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
    people.set(client.id, { id: client.id, wallet: client.wallet, x: round(message.x), y: round(message.y), z: round(message.z), f: round(message.f), m: Boolean(message.m), v: typeof message.v === 'string' && VESSEL.test(message.v) ? message.v : undefined, at: now })
    dirty = true
    return
  }
  // The answering machine: a missed call or a message for someone away, or playing back your own
  if (MACHINE_MESSAGES.has(message.t)) {
    if (client.id) await machine.handle(client, message)
    return
  }
  // They bought a drink at the club's bar (read it and show everyone), or chose which of theirs is on
  if (message.t === 'drank' || message.t === 'usedrink') {
    if (!client.wallet || Date.now() - (client.drankAt ?? 0) < 1000) return
    client.drankAt = Date.now()
    readDrink(client.id, message.t === 'usedrink' && findDrink(message.d) ? message.d : null)
    return
  }
  // Pets: an owner's own word to theirs (commands, settings) and the site's word on a purchase, from
  // anywhere on the page; a few a second at most
  if (message.t === 'petcmd' || message.t === 'petset' || message.t === 'petlook' || message.t === 'petsync' || message.t === 'petfed') {
    if (!client.id) return
    const now = Date.now()
    const gap = message.t === 'petsync' || message.t === 'petfed' ? 2000 : 250
    if (now - (client.petAt?.[message.t] ?? 0) < gap) return
    client.petAt = { ...client.petAt, [message.t]: now }
    const person = people.get(client.id) ?? { id: client.id, wallet: client.wallet }
    if (message.t === 'petcmd') return pets.command(person, message.id, String(message.c), now)
    if (message.t === 'petset') return pets.setting(person, message)
    if (message.t === 'petlook') return pets.look(person, message.id)
    if (message.t === 'petsync') return pets.sync(person)
    return pets.fed(person, message.id)
  }
  // This tab said it's 18+, or took it back
  if (message.t === 'adult') {
    client.adult = message.on === true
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
  // Someone's pet: each keeps its own gaps for each person
  if (message.t === 'petpet') return pets.pat(people.get(client.id), message.id, now)
  if (message.t === 'petthrow') return pets.throwBall(people.get(client.id), message.id, now)
  if (message.t === 'pettreat') return pets.treat(people.get(client.id), message.id, now)
  if (message.t === 'shroom') return eatMushroom(client, now)
  if (message.t === 'deck') return club.handle(client, message, now)
  // A kiss for one of the club's own: for someone with a drink from its bar running who said they're 18+
  if (message.t === 'kiss') {
    if (now - (client.kissedAt ?? 0) < KISS_GAP_MS || !(drinks.get(client.id)?.until > now) || !isAdult(client.id)) return
    if (!locals.kiss(people.get(client.id), String(message.id), now)) return
    client.kissedAt = now
    relay(client.id, { t: 'emote', id: client.id, e: 'kiss' })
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
    // One listener answers: a pet called by name or the speaker's own beside them, else a regular,
    // if the line is theirs to take
    const person = people.get(client.id)
    if (pets.heard(person, text, now, { named: false, gap: Math.min(Infinity, ...locals.snapshot().map((local) => Math.hypot(local.x - person.x, local.z - person.z))) })) return
    locals.heard(person, text, now)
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
      looksRead.delete(client.id)
      effects.delete(client.id)
      drinks.delete(client.id)
      awayNotes.delete(client.id)
      locals.left(client.id)
      pets.left(client.id)
      club.left(client.id)
    } else if (people.has(client.id)) {
      dirty = true
    }
  })
})

// Positions go out ten times a second, only when something changed; walkers idle a minute time
// out, away ones half an hour. The regulars and the pets move on with the same beat
setInterval(() => {
  const now = Date.now()
  const isAway = awayNow()
  for (const person of people.values()) if (now - person.at > (isAway(person.id) ? AWAY_IDLE_MS : IDLE_MS)) remove(person.id)
  locals.tick(now)
  pets.tick(now)
  club.tick(now)
  // A mushroom wearing off: everyone sees it go with this round of positions
  for (const [id, effect] of effects) {
    if (effect.until > now) continue
    effects.delete(id)
    if (people.has(id)) dirty = true
  }
  for (const [id, drink] of drinks) {
    if (drink.until > now) continue
    drinks.delete(id)
    if (people.has(id)) dirty = true
    // One queued up after it starts now
    if (connectionsOf(id).length) readDrink(id)
  }
  if (!dirty) return
  dirty = false
  const list = listOf()
  for (const client of clients) if (client.id) send(client, { t: 'people', list })
}, TICK_MS)

// Dead connections are dropped, and patches that regrew are forgotten
setInterval(() => {
  const now = Date.now()
  for (const [id, patches] of eaten) {
    for (const [patch, until] of patches) if (until <= now) patches.delete(patch)
    if (!patches.size) eaten.delete(id)
  }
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

// Stopping (PM2 restarts, Ctrl+C): what the regulars and the pets learned since the last save, and
// looks still being saved, are saved first
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    Promise.allSettled([locals.flush(), pets.flush(), ...looksSaving.values()])
      .then((results) => {
        for (const result of results) if (result.status === 'rejected') console.error('[island-presence]', result.reason)
      })
      .finally(() => process.exit(0))
  })
}
