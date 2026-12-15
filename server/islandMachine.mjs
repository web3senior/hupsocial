// The island's answering machine: while someone is away, whoever taps their sleeping figure hears
// their away greeting and can leave them a short message; just stopping by leaves a missed call.
// Each signed-in islander's machine keeps their latest MACHINE_KEEP messages (island_messages),
// private to them: they see who called, when and what they said, and can delete a message or block
// a caller. Callers need a wallet, so a message always says who it's from, and each caller reaches
// each islander at most once an hour. Lives in the presence server (islandPresence.mjs), which
// passes on the machine's messages:
//
//   client → { t: 'knock', to }               stopped by an away islander (a missed call)
//            { t: 'leave', to, text }         left them a message
//            { t: 'tape' }                    play back your own machine
//            { t: 'tapeseen' }                you've heard them all
//            { t: 'tapedel', id }             delete one
//            { t: 'tapeblock', wallet }       block a caller (their messages go too)
//   server → { t: 'machine', unread }         how many new messages are on your machine
//            { t: 'tape', list: [{ id, from, text, at, read }] }
//            { t: 'machinenote', text }       why a message couldn't be left, or that it was

// Messages kept on each machine (older ones drop off)
export const MACHINE_KEEP = 100
// Longest message, in characters
export const MESSAGE_MAX = 140
// One message (or missed call) per caller per islander this often
const CALL_GAP_S = 60 * 60
// A tab's requests to its own machine, at most this often
const TAPE_GAP_MS = 400

const unix = () => Math.floor(Date.now() / 1000)
const WALLET = /^0x[0-9a-f]{40}$/
const warn = (what, message) => console.warn(`[island-machine] ${what}:`, message)

/**
 * @param {{ database: () => Promise<object|null>, people: Map, isAway: (id: string) => boolean, connectionsOf: (id: string) => object[], tell: (id: string, message: object) => void, cleanLine: (text: string) => string }} options
 */
export function createMachine({ database, people, isAway, connectionsOf, tell, cleanLine }) {
  const walletOf = (id) => (typeof id === 'string' && id.startsWith('w:') ? id.slice(2) : null)

  /** Runs a query, or null when there's no database (or not the machine's tables yet). */
  async function query(sql, values) {
    const db = await database()
    if (!db) return null
    try {
      const [rows] = await db.query(sql, values)
      return rows
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') warn('query', error.message)
      return null
    }
  }

  /** Tells every tab of the islander with `wallet` how many new messages wait. */
  async function tellUnread(wallet) {
    const id = `w:${wallet}`
    if (!connectionsOf(id).length) return
    const rows = await query('SELECT COUNT(*) AS n FROM island_messages WHERE to_wallet = ? AND read_at IS NULL', [wallet])
    if (rows) tell(id, { t: 'machine', unread: Number(rows[0].n) })
  }

  /** The caller and the one they're calling, if a call may be made at all: both with wallets, the callee away, not blocked. */
  async function callBetween(client, to) {
    const from = client.wallet
    const callee = people.get(to)
    const wallet = walletOf(to)
    if (!from || !callee || !wallet || wallet === from || !isAway(to)) return null
    const blocked = await query('SELECT 1 FROM island_message_blocks WHERE wallet = ? AND blocked_wallet = ? LIMIT 1', [wallet, from])
    if (!blocked || blocked.length) return null
    return { from, to: wallet }
  }

  /** The caller's latest call to this islander within the hour, if any. */
  async function recentCall(from, to) {
    const rows = await query('SELECT id, text FROM island_messages WHERE to_wallet = ? AND from_wallet = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1', [to, from, unix() - CALL_GAP_S])
    return rows?.[0] ?? null
  }

  /** Keeps a machine to its latest MACHINE_KEEP messages. */
  async function prune(wallet) {
    const rows = await query('SELECT id FROM island_messages WHERE to_wallet = ? ORDER BY created_at DESC, id DESC LIMIT 1000 OFFSET ?', [wallet, MACHINE_KEEP])
    if (rows?.length) await query('DELETE FROM island_messages WHERE to_wallet = ? AND id IN (?)', [wallet, rows.map((row) => row.id)])
  }

  /** Someone stopped by an away islander: a missed call, once an hour. */
  async function knock(client, to) {
    const call = await callBetween(client, to)
    if (!call || (await recentCall(call.from, call.to))) return
    await query('INSERT INTO island_messages (to_wallet, from_wallet, text, created_at) VALUES (?, ?, NULL, ?)', [call.to, call.from, unix()])
    await prune(call.to)
    await tellUnread(call.to)
  }

  /** Someone left an away islander a message: on the hour's missed call if there is one, once an hour. */
  async function leave(client, to, text) {
    const line = cleanLine(String(text ?? '')).slice(0, MESSAGE_MAX)
    if (!line) return
    const call = await callBetween(client, to)
    if (!call) return tell(client.id, { t: 'machinenote', text: 'They can’t take a message right now' })
    const recent = await recentCall(call.from, call.to)
    if (recent?.text) return tell(client.id, { t: 'machinenote', text: 'You left them a message already. Try again in an hour' })
    if (recent) await query('UPDATE island_messages SET text = ?, read_at = NULL WHERE id = ?', [line, recent.id])
    else await query('INSERT INTO island_messages (to_wallet, from_wallet, text, created_at) VALUES (?, ?, ?, ?)', [call.to, call.from, line, unix()])
    await prune(call.to)
    tell(client.id, { t: 'machinenote', text: '📼 Message left. They’ll hear it when they’re back' })
    await tellUnread(call.to)
  }

  /** Plays back an islander's own machine, newest first. */
  async function play(client) {
    const rows = await query('SELECT id, from_wallet, text, created_at, read_at FROM island_messages WHERE to_wallet = ? ORDER BY created_at DESC, id DESC LIMIT ?', [client.wallet, MACHINE_KEEP])
    if (!rows) return
    tell(client.id, { t: 'tape', list: rows.map((row) => ({ id: Number(row.id), from: row.from_wallet, text: row.text, at: Number(row.created_at), read: row.read_at !== null })) })
  }

  /** What the presence server passes on: a message about the machine, from a signed-in tab. */
  async function handle(client, message) {
    if (!client.wallet) return
    const now = Date.now()
    if (now - (client.tapeAt ?? 0) < TAPE_GAP_MS) return
    client.tapeAt = now
    if (message.t === 'knock') return knock(client, String(message.to))
    if (message.t === 'leave') return leave(client, String(message.to), message.text)
    if (message.t === 'tape') return play(client)
    if (message.t === 'tapeseen') {
      await query('UPDATE island_messages SET read_at = ? WHERE to_wallet = ? AND read_at IS NULL', [unix(), client.wallet])
      return tellUnread(client.wallet)
    }
    if (message.t === 'tapedel') {
      await query('DELETE FROM island_messages WHERE id = ? AND to_wallet = ?', [Number(message.id) || 0, client.wallet])
      await play(client)
      return tellUnread(client.wallet)
    }
    if (message.t === 'tapeblock') {
      const blocked = String(message.wallet ?? '').toLowerCase()
      if (!WALLET.test(blocked) || blocked === client.wallet) return
      await query('INSERT IGNORE INTO island_message_blocks (wallet, blocked_wallet, created_at) VALUES (?, ?, ?)', [client.wallet, blocked, unix()])
      await query('DELETE FROM island_messages WHERE to_wallet = ? AND from_wallet = ?', [client.wallet, blocked])
      await play(client)
      return tellUnread(client.wallet)
    }
  }

  /** Someone signed in arrived: how many new messages wait for them. */
  const welcome = (person) => (person.wallet ? tellUnread(person.wallet) : null)

  return { handle, welcome }
}

/** The machine's message types, as the presence server routes them. */
export const MACHINE_MESSAGES = new Set(['knock', 'leave', 'tape', 'tapeseen', 'tapedel', 'tapeblock'])
