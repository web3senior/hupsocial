// The Hup Club's decks (components/island/HupClub): one DJ at a time plays the club's music for
// everyone on the island. The music itself is made in each visitor's browser (clubSound); what
// travels is the deck's state, small and seldom: the track, tempo, filter, echo, parts cut out, the
// light scene, a drop when one is coming, who's on the decks and who's waiting. The beat runs on
// this server's clock (`b0` beats at `t0` ms, `bpm` from then on), so every browser drops on the
// same beat; a tempo change starts the count again from the beat it's on, so nothing jumps.
//
// Taking the decks: a signed-in walker (an accountable name, as for talking) standing at the booth
// asks to `take` them. Free, they're theirs for SET_MINUTES; taken, they join the line. A DJ who
// leaves the island, walks off from the booth for a while or runs out of time hands the decks to
// the next in line who's still on the island (their browser walks them to the booth), or back to
// the club's own house groove when nobody's waiting. Only the DJ may change the deck or call a drop.
//
// Protocol: client → { t: 'deck', a: 'take' | 'leave' | 'drop' } and { t: 'deck', a: 'set', track?,
// bpm?, filter?, echo?, mutes?, scene? }; server → { t: 'club', c: state } to everyone when it
// changes, and { t: 'decknote', text } to one person when they can't.

import { CLUB_SPOTS, clubAt } from '../src/components/island/terrain.js'
import { BPM_RANGE, BUILD_BEATS, CLUB_DEFAULTS, PARTS, SCENES, SET_MINUTES, TRACKS } from '../src/components/island/clubTracks.js'

// How near the DJ's spot behind the decks someone must stand to take them (metres), how far a DJ
// may wander, and for how long, before the decks pass on
const TAKE_REACH = 4.5
const WANDER_REACH = 7
const WANDER_MS = 10_000
const LINE_MAX = 12
// A DJ's changes: at most this many a second; a drop at most once every DROP_GAP beats
const SETS_PER_SECOND = 12
const DROP_GAP = 16
const ALL_PARTS = PARTS.reduce((bits, part) => bits | part.bit, 0)

const BOOTH = clubAt(CLUB_SPOTS.dj.x, CLUB_SPOTS.dj.z - 0.85)

/**
 * @param {{ people: Map<string, { x: number, z: number }>, broadcast: (message: object) => void, tell: (id: string, message: object) => void }} world
 */
export function createClub({ people, broadcast, tell }) {
  const deck = { dj: null, until: 0, ...CLUB_DEFAULTS, from: 0, prev: CLUB_DEFAULTS.track, drop: null, lastDrop: -Infinity, b0: 0, t0: Date.now() }
  let line = []
  let dirty = false
  // When the DJ was last seen at the booth, and their recent changes (for the rate limit)
  let seenAt = 0
  let sets = []

  const beatAt = (now) => deck.b0 + ((now - deck.t0) * deck.bpm) / 60_000
  const nearBooth = (id, reach) => {
    const person = people.get(id)
    return Boolean(person) && Math.hypot(person.x - BOOTH.x, person.z - BOOTH.z) <= reach
  }

  /** The state every browser plays from, with this server's time so they can line their clocks up. */
  const snapshot = () => {
    const { dj, until, track, from, prev, bpm, b0, t0, filter, echo, mutes, scene, drop } = deck
    return { dj, until, track, from, prev, bpm, b0, t0, filter, echo, mutes, scene, drop, line, now: Date.now() }
  }
  const announce = () => {
    dirty = false
    broadcast({ t: 'club', c: snapshot() })
  }

  /** Starts the count again from the beat it's on, at a new tempo. */
  function setTempo(bpm, now) {
    deck.b0 = beatAt(now)
    deck.t0 = now
    deck.bpm = bpm
  }

  /** Changes the track from the next bar, so the switch lands on the one. */
  function setTrack(track, now) {
    if (track === deck.track) return
    deck.prev = beatAt(now) < deck.from ? deck.prev : deck.track
    deck.from = Math.ceil(beatAt(now) / 4) * 4
    deck.track = track
  }

  /** Hands the decks to the next in line still on the island, or back to the house groove. */
  function passOn(now, why) {
    const was = deck.dj
    if (was && why) tell(was, { t: 'decknote', text: why })
    line = line.filter((id) => people.has(id))
    deck.dj = line.shift() ?? null
    deck.drop = null
    if (deck.dj) {
      deck.until = now + SET_MINUTES * 60_000
      seenAt = now
      sets = []
      tell(deck.dj, { t: 'decknote', text: 'You’re on the decks. Have fun!' })
    } else {
      deck.until = 0
      deck.filter = CLUB_DEFAULTS.filter
      deck.echo = CLUB_DEFAULTS.echo
      deck.mutes = CLUB_DEFAULTS.mutes
      deck.scene = CLUB_DEFAULTS.scene
      setTrack(CLUB_DEFAULTS.track, now)
      if (deck.bpm !== CLUB_DEFAULTS.bpm) setTempo(CLUB_DEFAULTS.bpm, now)
    }
    announce()
  }

  /** A walker asks for the decks: theirs if they're free, else a place in line. */
  function take(client, now) {
    const id = client.id
    if (!client.wallet) return tell(id, { t: 'decknote', text: 'Sign in to DJ, so the crowd knows who’s playing' })
    if (deck.dj === id) return
    if (!nearBooth(id, TAKE_REACH)) return tell(id, { t: 'decknote', text: 'Walk up to the DJ booth to take the decks' })
    if (!deck.dj && (!line.length || line[0] === id)) {
      line = line.filter((other) => other !== id)
      line.unshift(id)
      return passOn(now, null)
    }
    if (line.includes(id)) return
    if (line.length >= LINE_MAX) return tell(id, { t: 'decknote', text: 'The line for the decks is full. Try again later' })
    line.push(id)
    tell(id, { t: 'decknote', text: `You’re number ${line.length} in line for the decks` })
    announce()
  }

  /** Takes a person off the decks or out of the line. */
  function leave(id, now) {
    if (deck.dj === id) return passOn(now, null)
    if (!line.includes(id)) return
    line = line.filter((other) => other !== id)
    announce()
  }

  /** The DJ changes the deck: each field checked, anything off left as it was. */
  function set(message, now) {
    sets = sets.filter((at) => now - at < 1000)
    if (sets.length >= SETS_PER_SECOND) return
    sets.push(now)
    if (Number.isInteger(message.track) && TRACKS[message.track]) setTrack(message.track, now)
    if (Number.isInteger(message.bpm) && message.bpm >= BPM_RANGE[0] && message.bpm <= BPM_RANGE[1] && message.bpm !== deck.bpm) setTempo(message.bpm, now)
    if (typeof message.filter === 'number' && Number.isFinite(message.filter)) deck.filter = Math.round(Math.max(0, Math.min(1, message.filter)) * 100) / 100
    if (typeof message.echo === 'boolean') deck.echo = message.echo
    if (Number.isInteger(message.mutes)) deck.mutes = message.mutes & ALL_PARTS
    if (Number.isInteger(message.scene) && SCENES[message.scene]) deck.scene = message.scene
    dirty = true
  }

  /** The DJ calls a drop: a build-up from the next bar, the drop BUILD_BEATS later. */
  function drop(now) {
    const beat = beatAt(now)
    if (deck.drop !== null && beat < deck.drop + 4) return
    if (beat - deck.lastDrop < DROP_GAP) return
    deck.drop = Math.ceil(beat / 4) * 4 + BUILD_BEATS
    deck.lastDrop = deck.drop
    announce()
  }

  return {
    snapshot,
    /** A `deck` message from a connection standing on the island. */
    handle(client, message, now) {
      if (message.a === 'take') return take(client, now)
      if (message.a === 'leave') return leave(client.id, now)
      if (client.id !== deck.dj) return
      if (message.a === 'set') return set(message, now)
      if (message.a === 'drop') return drop(now)
    },
    /** Someone's last connection closed. */
    left(id) {
      leave(id, Date.now())
    },
    /** With every round of positions: sets that ran out or were walked away from, a drop played, changes to send. */
    tick(now) {
      if (deck.dj) {
        if (!people.has(deck.dj)) return passOn(now, null)
        if (now >= deck.until) return passOn(now, 'Your set is over. Thanks for playing!')
        if (nearBooth(deck.dj, WANDER_REACH)) seenAt = now
        else if (now - seenAt > WANDER_MS) return passOn(now, 'You left the decks, so the next DJ is on')
      } else if (line.length) {
        line = line.filter((id) => people.has(id))
        if (line.length) return passOn(now, null)
        dirty = true
      }
      if (deck.drop !== null && beatAt(now) > deck.drop + 8) {
        deck.drop = null
        dirty = true
      }
      if (dirty) announce()
    },
  }
}
