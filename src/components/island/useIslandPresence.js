/**
 * @file components/island/useIslandPresence.js
 * @description The browser side of Hup Island's live presence (server/islandPresence.mjs): one
 * WebSocket that sends where you are and hears where everyone else is. Positions arrive about ten
 * times a second; they go into a ref the 3D scene reads every frame, so React only re-renders when
 * someone arrives or leaves. A chat sign-in token, if you hold one, shows you under your wallet;
 * `showName()` signs one in for a visitor who wants their name over their head.
 * `emote()` and `say()` play an emote or a speech bubble over your walker and send it to everyone;
 * `shows` holds who is emoting or talking right now (`me` for you), each cleared once it's played.
 * Several tabs (or devices) of one person are one walker: the server keys it by wallet, or by this
 * browser's own id for a visitor without one, and each tab hides that walker as itself.
 * `setAway(true)` shows you as away to everyone, for this visit; you're also shown away while none
 * of your tabs is in front (each tab tells the server when it's hidden, or when its window has been
 * left for another app or window for a few seconds). The server's word on it
 * (`you`) is taken over, so the latest choice on any of your tabs or devices is what every switch
 * shows. `setGender('girl' | 'boy')` chooses the figure you walk as and `setStyle` your look,
 * shared the same way; `gender` is null until you choose (your id picks meanwhile). Signed in, both
 * are saved under your wallet by the server and come back on every device (what's saved wins over
 * this browser's copy); this browser keeps a copy too, which is all a visitor without a wallet has.
 * Everyone's figure and away state come with the roster.
 * `eatMushroom()` eats from the magic mushroom patch you stand at; the server rolls what it does and
 * everyone sees it play over the eater (`shows`' `effect`: { e, at, until }, `me` for you). `ate` is
 * your latest bite, `bare` the patches you ate bare (patch → when it regrows, ms) and `shroomNote`
 * why the server wouldn't let you eat.
 * The island's regulars (localsWorld) come from the server too: where each one is and what they're
 * doing in `localsRef` (read by Locals and Walker each frame), which of them are about in `locals`,
 * their bubbles and emotes in `shows` under their own ids, and how you stand with each in
 * `localsYou` (id → { name, affection, hearts, talks, notes, met }). Their lines reach the feed only
 * from those near you, so three chatty locals across the island don't crowd it.
 *
 * The Hup Club's decks come from the server too (into clubLive, read by the music and the lights);
 * `deck()` takes, leaves or plays them, and `deckNote` is the server's word on why not, or your turn.
 *
 * NEXT_PUBLIC_ISLAND_WS_URL points at the server; by default it's the site's own /island-ws (the
 * proxy forwards it), or port 3012 on this machine in development.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { clearChatToken, ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'
import { GENDERS, SAY_MAX, SAY_STACK, emoteSeconds, findEmote, saySeconds } from './islandSocial'
import { findLocal, isLocal, localY } from './localsWorld'
import { findMushroomEffect } from './mushroomWorld'
import { findDrink } from '@/config/islandClubBar'
import { petIdOf } from '@/config/islandPets'
import { PET_FEELINGS } from './petWorld'
import { clearClub, takeClub } from './clubLive'
import { STYLE_MAX, STYLE_PATTERN } from './islanderFigure'

const HEARTBEAT_MS = 5000
const LINES_KEPT = 4
const SEND_MS = 100
// A regular's line goes into the feed only from this close to you
const LOCAL_FEED_RANGE = 30
const GUEST_KEY = 'hup:island-guest'
/**
 * One choice this browser keeps for the island, as a small store over localStorage: its tabs agree
 * (storage events), and it holds next visit. `parse` turns the stored text into the value (null
 * for none).
 */
const keptSetting = (key, parse) => {
  const listeners = new Set()
  const read = () => {
    try {
      return parse(window.localStorage.getItem(key))
    } catch {
      return parse(null)
    }
  }
  const write = (value) => {
    if (value === read()) return
    try {
      if (value == null) window.localStorage.removeItem(key)
      else window.localStorage.setItem(key, value)
    } catch {
      /* storage off: the server still knows for this visit */
    }
    for (const listener of listeners) listener()
  }
  const subscribe = (listener) => {
    const onStorage = (event) => {
      if (event.key === key || event.key === null) listener()
    }
    listeners.add(listener)
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  }
  return { read, write, subscribe }
}

/** The figure you chose to walk as, 'girl' or 'boy'; null until you choose. */
const genderSetting = keptSetting('hup:island-gender', (text) => (GENDERS.includes(text) ? text : null))
/** Your own look (islanderFigure's style text); null while your id picks it all. A copy: signed in, the server's saved one wins. */
const styleSetting = keptSetting('hup:island-style', (text) => (text && text.length <= STYLE_MAX && STYLE_PATTERN.test(text) ? text : null))
/** What your answering machine says to whoever stops by while you're away (your away greeting); '' for none. */
const awayNoteSetting = keptSetting('hup:island-away-note', (text) => (typeof text === 'string' ? text.slice(0, 80) : ''))
/** An away islander's greeting, as the server passes it on. */
const awayNoteOf = (person) => (person.a === 1 && typeof person.an === 'string' ? person.an.slice(0, 80) : '')

/** What a regular keeps doing until the server says otherwise, as an emote held this many seconds. */
const HELD = new Map([
  ['sunbathe', emoteSeconds('sunbathe')],
  ['dance', 600],
])

/** Whether you said you're 18+ and want adult looks (nude) shown, yours and others'; off by default. */
const adultSetting = keptSetting('hup:island-adult', (text) => text === '1')
// Choosing a look sends it once you pause, so trying colours doesn't trip the server's gap
const STYLE_SEND_MS = 700

/** The id this browser walks under when no wallet is signed in, so its tabs are one islander. */
const guestId = () => {
  try {
    let id = window.localStorage.getItem(GUEST_KEY)
    if (!/^[a-z0-9]{8,32}$/.test(id || '')) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('')
      window.localStorage.setItem(GUEST_KEY, id)
    }
    return id
  } catch {
    return undefined
  }
}

/** The figure someone else walks as, from the server's list; null when they haven't chosen. */
const genderOf = (person) => (GENDERS.includes(person.b) ? person.b : null)
/** Their own look, from the server's list; null when they haven't chosen one. */
const styleOf = (person) => (typeof person.st === 'string' && STYLE_PATTERN.test(person.st) ? person.st : null)

// Leaving the window for another app or window counts as away only after this long, so signing
// in a wallet popup or a glance elsewhere doesn't flicker your figure
const BLUR_AWAY_MS = 10_000

/** Whether this tab is the one in front. */
const tabVisible = () => document.visibilityState === 'visible'
/** Whether you're on the island right now: its tab in front, and its window the one in use. */
const inFront = () => tabVisible() && document.hasFocus()

const socketUrl = () => {
  if (process.env.NEXT_PUBLIC_ISLAND_WS_URL) return process.env.NEXT_PUBLIC_ISLAND_WS_URL
  if (process.env.NODE_ENV !== 'production') return `ws://${window.location.hostname}:3012/island-ws`
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/island-ws`
}

/**
 * @param {string|undefined} address the connected wallet, if any
 * @returns {{ peopleRef: object, roster: Array<{ id: string, wallet: string|null, gender: string|null, away: boolean }>, me: { id: string, wallet: string|null }|null, move: Function, showName: Function, emote: Function, say: Function, shows: Map<string, { emote?: { e: string, at: number }, says?: Array<{ text: string, at: number, until: number }> }>, online: boolean, away: boolean, setAway: (on: boolean) => void, gender: 'girl'|'boy'|null, setGender: (gender: 'girl'|'boy') => void }}
 */
export default function useIslandPresence(address, signMessageAsync, chainId) {
  // Everyone else, by id: { wallet, target: {x,y,z,f,m}, seen } — read by the scene each frame
  const peopleRef = useRef(new Map())
  const [roster, setRoster] = useState([])
  const [me, setMe] = useState(null)
  const [online, setOnline] = useState(false)
  // Who is emoting or talking: id (or 'me') → { emote?: { e, at }, say?: { text, at } }
  const [shows, setShows] = useState(() => new Map())
  const timers = useRef(new Set())
  // The last few lines said on the island (yours too), for the feed over the talk box while you
  // type on a phone, where the keyboard hides the speech bubbles
  const [lines, setLines] = useState([])
  const logLine = useCallback((id, wallet, text, name = null) => {
    const at = Date.now()
    setLines((current) => [...current.slice(-(LINES_KEPT - 1)), { key: `${at}:${id}`, id, wallet, text, at, ...(name ? { name } : {}) }])
  }, [])
  // Away by your own say, for this visit (the ref is what a reconnect tells the server)
  const [away, setAwayState] = useState(false)
  const awayRef = useRef(false)
  // Whether this tab last told the server it's in front (what a reconnect says too)
  const frontRef = useRef(true)
  const gender = useSyncExternalStore(genderSetting.subscribe, genderSetting.read, () => null)
  const style = useSyncExternalStore(styleSetting.subscribe, styleSetting.read, () => null)
  const adult = useSyncExternalStore(adultSetting.subscribe, adultSetting.read, () => false)
  const awayNote = useSyncExternalStore(awayNoteSetting.subscribe, awayNoteSetting.read, () => '')
  // Your answering machine: how many new messages, the tape once played back, and the server's word
  // on a message you tried to leave
  const [machineUnread, setMachineUnread] = useState(0)
  const [tape, setTape] = useState(null)
  const [machineNote, setMachineNote] = useState(null)
  const styleTimer = useRef(null)
  // Magic mushrooms: your latest bite ({ e, at }), the patches you ate bare (patch → regrows at, ms),
  // why you couldn't eat, and who the island has shown under one until when (so the list repeating
  // it doesn't start it over)
  const [ate, setAte] = useState(null)
  const [bare, setBare] = useState(() => new Map())
  const [shroomNote, setShroomNote] = useState(null)
  // Why the server wouldn't let you take or play the club's decks, or that it's your turn
  const [deckNote, setDeckNote] = useState(null)
  const effectsSeen = useRef(new Map())
  // The island's regulars: where each is and what they're doing (id → { target }, ten times a
  // second, read each frame without re-rendering), which are about, and how you stand with each
  const localsRef = useRef(new Map())
  const [locals, setLocals] = useState([])
  const [localsYou, setLocalsYou] = useState(() => new Map())
  // People's pets: what each is and where (number → { info, target, flight }, the position read each
  // frame without re-rendering), what each on the island is (a new list whenever one comes, goes or
  // is renamed), how you stand with each, your own pets, and the last thing one couldn't do for you
  const petsRef = useRef(new Map())
  const [pets, setPets] = useState([])
  const [petYou, setPetYou] = useState(() => new Map())
  const [myPets, setMyPets] = useState({ list: [], plots: [] })
  const [petNote, setPetNote] = useState(null)

  /** Puts an emote or a line over someone's head, and takes it down when it has played. */
  const show = useCallback((id, kind, value, seconds) => {
    const at = Date.now()
    setShows((current) => new Map(current).set(id, { ...current.get(id), [kind]: { ...value, at } }))
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      setShows((current) => {
        const entry = current.get(id)
        if (entry?.[kind]?.at !== at) return current
        const next = new Map(current)
        const { [kind]: _done, ...rest } = entry
        if (Object.keys(rest).length) next.set(id, rest)
        else next.delete(id)
        return next
      })
    }, seconds * 1000)
    timers.current.add(timer)
  }, [])

  /**
   * Adds a line to someone's speech bubbles: quick lines stack (the last SAY_STACK of them) instead
   * of replacing each other, and each goes when its own time is up.
   */
  const showSay = useCallback((id, text) => {
    const at = Date.now()
    const seconds = saySeconds(text)
    // `until` lets the bubble fade itself out just before it's taken away
    setShows((current) => {
      const entry = current.get(id)
      return new Map(current).set(id, { ...entry, says: [...(entry?.says ?? []), { text, at, until: at + seconds * 1000 }].slice(-SAY_STACK) })
    })
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      setShows((current) => {
        const entry = current.get(id)
        if (!entry?.says?.some((line) => line.at === at)) return current
        const next = new Map(current)
        const says = entry.says.filter((line) => line.at !== at)
        const { says: _gone, ...rest } = entry
        const kept = says.length ? { ...rest, says } : rest
        if (Object.keys(kept).length) next.set(id, kept)
        else next.delete(id)
        return next
      })
    }, seconds * 1000)
    timers.current.add(timer)
  }, [])

  /** Takes down an emote or a line over someone before its time is up. */
  const unshow = useCallback((id, kind) => {
    setShows((current) => {
      const entry = current.get(id)
      if (!entry?.[kind]) return current
      const next = new Map(current)
      const { [kind]: _gone, ...rest } = entry
      if (Object.keys(rest).length) next.set(id, rest)
      else next.delete(id)
      return next
    })
  }, [])

  /** Plays a mushroom's effect over someone (`me` for you) for the seconds it has left. */
  /** A drink from the club's bar running for someone (`id`, 'me' for you): its dance and glow, until it runs out. */
  const drinksSeen = useRef(new Map())
  // The drinks you have running, each with when it runs out: [{ d, until }]
  const [myDrinks, setMyDrinks] = useState([])
  const showDrink = useCallback(
    (id, d, seconds) => {
      if (!findDrink(d) || !(seconds > 0)) return
      const until = Date.now() + seconds * 1000
      drinksSeen.current.set(id, until)
      show(id, 'drink', { d, until }, seconds)
    },
    [show],
  )
  const showEffect = useCallback(
    (id, e, seconds) => {
      if (!findMushroomEffect(e) || !(seconds > 0)) return
      const until = Date.now() + seconds * 1000
      effectsSeen.current.set(id, until)
      show(id, 'effect', { e, until }, seconds)
    },
    [show],
  )

  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) window.clearTimeout(timer)
      pending.clear()
    }
  }, [])
  // The chat sign-in token, if this wallet holds one: one made here or in the Chat dock is picked up at once
  const token = useSyncExternalStore(
    subscribeChatToken,
    () => (address ? readChatToken(address) : null),
    () => null,
  )
  const socket = useRef(null)
  const myId = useRef(null)
  const last = useRef({ pose: null, sentAt: 0, sent: '' })

  // Who's around changed: re-render the roster only when someone came, went, changed figure or
  // went away or came back
  const syncRoster = useCallback(() => {
    const next = [...peopleRef.current.entries()].map(([id, person]) => ({ id, wallet: person.wallet, gender: person.gender, style: person.style, away: person.away, awayNote: person.awayNote }))
    setRoster((current) =>
      current.length === next.length &&
      current.every((entry, i) => entry.id === next[i].id && entry.wallet === next[i].wallet && entry.gender === next[i].gender && entry.style === next[i].style && entry.away === next[i].away && entry.awayNote === next[i].awayNote)
        ? current
        : next,
    )
  }, [])

  /**
   * How you stand, as the server has it (the latest choice of any of your tabs or devices): away
   * or not, your figure and your look (for a signed-in wallet, what's saved for it). No figure or
   * look there (null) means none was chosen anywhere, so yours here stays; an empty look means it
   * was reset, so it's reset here too.
   */
  const takeSelf = useCallback((you) => {
    if (typeof you.away === 'boolean') {
      awayRef.current = you.away
      setAwayState(you.away)
    }
    if (GENDERS.includes(you.gender)) genderSetting.write(you.gender)
    // A look chosen on another tab or device; while you're choosing here (a send pending), yours stands
    if (typeof you.style === 'string' && !styleTimer.current) styleSetting.write(you.style || null)
  }, [])

  /**
   * Where the regulars are now, from the server's list. Sunbathing and dancing are shown as the
   * emote while they last (so someone arriving meanwhile sees it too) and end when they get up or
   * step off for anything else.
   */
  const takeLocals = useCallback(
    (list) => {
      if (!Array.isArray(list)) return
      const known = localsRef.current
      for (const entry of list) {
        if (!findLocal(entry?.id) || !Number.isFinite(entry.x) || !Number.isFinite(entry.z)) continue
        const was = known.get(entry.id)?.target.a
        known.set(entry.id, { target: { ...entry, y: localY(entry.x, entry.z) } })
        if (HELD.has(entry.a) && was !== entry.a) show(entry.id, 'emote', { e: entry.a, seconds: HELD.get(entry.a) }, HELD.get(entry.a))
        else if (HELD.has(was) && entry.a !== was) unshow(entry.id, 'emote')
      }
      const ids = [...known.keys()]
      setLocals((current) => (current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids))
    },
    [show, unshow],
  )

  /** Pets that came onto the island (or were renamed): what each is, and a fresh list so they redraw. */
  const takePets = useCallback((infos, list) => {
    const known = petsRef.current
    for (const info of Array.isArray(infos) ? infos : []) {
      if (!Number.isInteger(info?.id) || typeof info.b !== 'string') continue
      const entry = known.get(info.id)
      if (entry) entry.info = info
      else known.set(info.id, { info, target: null, flight: null })
    }
    for (const place of Array.isArray(list) ? list : []) {
      const entry = known.get(place?.id)
      if (entry && Number.isFinite(place.x) && Number.isFinite(place.z)) entry.target = place
    }
    setPets([...known.values()].filter((entry) => entry.target).map((entry) => entry.info))
  }, [])

  // The connection, opened again (with a growing wait) whenever it drops, and anew when the token changes
  useEffect(() => {
    let closed = false
    let retry = null
    let wait = 1000
    const people = peopleRef.current
    const regulars = localsRef.current
    const ownPets = petsRef.current
    const connect = () => {
      let ws
      try {
        ws = new WebSocket(socketUrl())
      } catch {
        return
      }
      socket.current = ws
      ws.onopen = () => {
        wait = 1000
        ws.send(
          JSON.stringify({ t: 'hello', token: token || undefined, guest: guestId(), away: awayRef.current || undefined, note: (awayRef.current && awayNoteSetting.read()) || undefined, visible: frontRef.current, adult: adultSetting.read() || undefined, gender: genderSetting.read() || undefined, style: styleSetting.read() || undefined }),
        )
      }
      ws.onmessage = (event) => {
        let message
        try {
          message = JSON.parse(event.data)
        } catch {
          return
        }
        if (message.t === 'welcome') {
          myId.current = message.you.id
          setMe({ id: message.you.id, wallet: message.you.wallet })
          setOnline(true)
          takeSelf(message.you)
          people.clear()
          for (const person of message.people) {
            people.set(person.id, { wallet: person.wallet, gender: genderOf(person), style: styleOf(person), away: person.a === 1, awayNote: awayNoteOf(person), target: person, seen: Date.now() })
            if (person.fx) showEffect(person.id, person.fx, person.fs)
            if (person.dk) showDrink(person.id, person.dk, person.ds)
          }
          syncRoster()
          takeLocals(message.locals)
          takeClub(message.club)
          ownPets.clear()
          takePets(message.pets?.info, message.pets?.list)
          // Show up where you stand right away
          last.current.sent = ''
          if (last.current.pose) ws.send(JSON.stringify({ t: 'move', ...last.current.pose }))
        } else if (message.t === 'people') {
          const now = Date.now()
          for (const person of message.list) {
            if (person.id === myId.current) continue
            const known = people.get(person.id)
            const entry = { wallet: person.wallet, gender: genderOf(person), style: styleOf(person), away: person.a === 1, awayNote: awayNoteOf(person), target: person, seen: now }
            if (known) Object.assign(known, entry)
            else people.set(person.id, entry)
            // Under a mushroom the island hasn't shown yet (they ate before you came)
            if (person.fx && !((effectsSeen.current.get(person.id) ?? 0) > now)) showEffect(person.id, person.fx, person.fs)
            if (person.dk && !((drinksSeen.current.get(person.id) ?? 0) > now)) showDrink(person.id, person.dk, person.ds)
          }
          syncRoster()
        } else if (message.t === 'you') {
          takeSelf(message)
        } else if (message.t === 'gone') {
          people.delete(message.id)
          syncRoster()
        } else if (message.t === 'emote') {
          if (ownPets.has(petIdOf(message.id)) && PET_FEELINGS[message.e]) show(message.id, 'emote', { e: message.e }, 2.6)
          else if ((people.has(message.id) || regulars.has(message.id)) && findEmote(message.e)) show(message.id, 'emote', { e: message.e }, emoteSeconds(message.e))
        } else if (message.t === 'say') {
          const text = typeof message.text === 'string' ? message.text.slice(0, SAY_MAX) : ''
          if (ownPets.has(petIdOf(message.id)) && text) {
            showSay(message.id, text)
            const pet = ownPets.get(petIdOf(message.id))
            const mine = last.current.pose
            if (pet.target && (!mine || Math.hypot(mine.x - pet.target.x, mine.z - pet.target.z) < LOCAL_FEED_RANGE)) logLine(message.id, null, text, pet.info?.n)
          } else if (isLocal(message.id) && regulars.has(message.id) && text) {
            showSay(message.id, text)
            const spot = regulars.get(message.id).target
            const mine = last.current.pose
            if (!mine || Math.hypot(mine.x - spot.x, mine.z - spot.z) < LOCAL_FEED_RANGE) logLine(message.id, null, text)
          } else if (people.has(message.id) && text) {
            showSay(message.id, text)
            logLine(message.id, people.get(message.id).wallet, text)
          }
        } else if (message.t === 'shroom') {
          if (message.id === myId.current) {
            showEffect('me', message.e, message.s)
            setAte({ e: message.e, at: Date.now() })
            if (Number.isInteger(message.p) && message.r > 0) setBare((current) => new Map(current).set(message.p, Date.now() + message.r * 1000))
          } else if (people.has(message.id)) showEffect(message.id, message.e, message.s)
        } else if (message.t === 'machine') {
          if (Number.isFinite(message.unread)) setMachineUnread(Math.max(0, message.unread))
        } else if (message.t === 'tape') {
          if (Array.isArray(message.list)) setTape(message.list.filter((entry) => Number.isFinite(entry?.id) && typeof entry.from === 'string'))
        } else if (message.t === 'machinenote') {
          if (typeof message.text === 'string' && message.text) setMachineNote({ text: message.text, at: Date.now() })
        } else if (message.t === 'drinks') {
          const now = Date.now()
          setMyDrinks(Array.isArray(message.list) ? message.list.filter((entry) => findDrink(entry?.d) && entry.s > 0).map((entry) => ({ d: entry.d, until: now + entry.s * 1000 })) : [])
        } else if (message.t === 'drink') {
          if (message.id === myId.current) showDrink('me', message.d, message.s)
          else if (people.has(message.id)) showDrink(message.id, message.d, message.s)
        } else if (message.t === 'shroomnote') {
          if (typeof message.text === 'string' && message.text) setShroomNote({ text: message.text, at: Date.now() })
        } else if (message.t === 'locals') {
          takeLocals(message.list)
        } else if (message.t === 'club') {
          takeClub(message.c)
        } else if (message.t === 'decknote') {
          if (typeof message.text === 'string' && message.text) setDeckNote({ text: message.text, at: Date.now() })
        } else if (message.t === 'petsin') {
          takePets(message.list, null)
        } else if (message.t === 'pets') {
          if (Array.isArray(message.list)) {
            let arrived = false
            for (const place of message.list) {
              const entry = ownPets.get(place?.id)
              if (!entry || !Number.isFinite(place.x) || !Number.isFinite(place.z)) continue
              if (!entry.target) arrived = true
              entry.target = place
            }
            if (arrived) setPets([...ownPets.values()].filter((entry) => entry.target).map((entry) => entry.info))
          }
        } else if (message.t === 'petsout') {
          if (Array.isArray(message.ids)) {
            for (const id of message.ids) ownPets.delete(id)
            setPets([...ownPets.values()].filter((entry) => entry.target).map((entry) => entry.info))
          }
        } else if (message.t === 'petball') {
          const entry = ownPets.get(message.id)
          if (entry && Array.isArray(message.from) && Array.isArray(message.to)) entry.flight = { by: message.by, from: message.from, to: message.to, at: performance.now() }
        } else if (message.t === 'petyou') {
          if (Number.isInteger(message.id)) {
            const { t: _type, ...standing } = message
            setPetYou((current) => new Map(current).set(message.id, standing))
          }
        } else if (message.t === 'petnote') {
          if (typeof message.text === 'string' && message.text) setPetNote({ text: message.text, at: Date.now() })
        } else if (message.t === 'mypets') {
          if (Array.isArray(message.list)) setMyPets({ list: message.list, plots: Array.isArray(message.plots) ? message.plots : [] })
        } else if (message.t === 'localsyou') {
          if (Array.isArray(message.list)) setLocalsYou(new Map(message.list.filter((entry) => findLocal(entry?.id)).map((entry) => [entry.id, entry])))
        }
      }
      ws.onclose = () => {
        setOnline(false)
        if (closed) return
        retry = window.setTimeout(connect, wait)
        wait = Math.min(wait * 2, 30_000)
      }
    }
    connect()
    return () => {
      closed = true
      window.clearTimeout(retry)
      socket.current?.close()
      socket.current = null
      people.clear()
      setRoster([])
      setMe(null)
      regulars.clear()
      setLocals([])
      setLocalsYou(new Map())
      ownPets.clear()
      setPets([])
      setPetYou(new Map())
      setMyPets({ list: [], plots: [] })
      clearClub()
    }
  }, [token, syncRoster, show, showSay, showEffect, showDrink, takeSelf, logLine, takeLocals, takePets])

  // Away while this tab is behind others or the window is minimised (at once), or while you're in
  // another app or window (after a short grace). Back the moment you return. The server shows you
  // away only when none of your tabs is in front
  useEffect(() => {
    let grace = null
    const report = () => {
      window.clearTimeout(grace)
      grace = null
      // A hidden tab's world stops drawing mid-stride, so the walker never says it stopped: say it
      // here, or you'd walk on the spot for everyone and your pets would keep hurrying after you
      if (document.visibilityState !== 'visible' && last.current.pose?.m) {
        last.current.pose = { ...last.current.pose, m: false }
        const ws = socket.current
        if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'move', ...last.current.pose }))
      }
      const front = inFront()
      if (front === frontRef.current) return
      frontRef.current = front
      const ws = socket.current
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'tab', visible: front }))
    }
    const onBlur = () => {
      // Hidden is reported by visibilitychange; a window merely left waits out the grace first
      window.clearTimeout(grace)
      grace = window.setTimeout(report, BLUR_AWAY_MS)
    }
    frontRef.current = tabVisible()
    if (!document.hasFocus()) onBlur()
    document.addEventListener('visibilitychange', report)
    window.addEventListener('focus', report)
    window.addEventListener('blur', onBlur)
    return () => {
      window.clearTimeout(grace)
      document.removeEventListener('visibilitychange', report)
      window.removeEventListener('focus', report)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // A heartbeat keeps you on the island while you stand still or look at the map. Only from a tab
  // you're looking at: a background tab mustn't pull your walker back to where it last stood there
  useEffect(() => {
    const beat = window.setInterval(() => {
      const ws = socket.current
      if (document.visibilityState !== 'visible') return
      if (ws?.readyState === 1 && last.current.pose) ws.send(JSON.stringify({ t: 'move', ...last.current.pose, m: false }))
    }, HEARTBEAT_MS)
    return () => window.clearInterval(beat)
  }, [])

  /** Where you are now (from the walker, ~10×/s): sent when it changed, at most ten times a second. */
  const move = useCallback((pose) => {
    last.current.pose = pose
    const ws = socket.current
    if (ws?.readyState !== 1) return
    const now = Date.now()
    const key = `${pose.x.toFixed(2)},${pose.y.toFixed(2)},${pose.z.toFixed(2)},${pose.f.toFixed(2)},${pose.m},${pose.v ?? ''}`
    if (key === last.current.sent || now - last.current.sentAt < SEND_MS) return
    last.current.sent = key
    last.current.sentAt = now
    ws.send(JSON.stringify({ t: 'move', ...pose }))
  }, [])

  /**
   * Sign in once (the chat sign-in) so others see your name instead of "Islander". A token this
   * browser already holds that left you nameless wasn't accepted (revoked, or from another server),
   * so it's dropped and a fresh one signed; reusing it would change nothing.
   */
  const showName = useCallback(async () => {
    if (!address) return
    if (token && me && !me.wallet) clearChatToken(address)
    await ensureChatSession(address, signMessageAsync, chainId)
  }, [address, signMessageAsync, chainId, token, me])

  /** Show as away, or back. For this visit, and told to the server at once, so everyone sees it. */
  const setAway = useCallback((on) => {
    awayRef.current = on
    setAwayState(on)
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'away', on, note: (on && awayNoteSetting.read()) || undefined }))
  }, [])

  /** Sets your away greeting, kept on this device: what callers hear while you're away (now, if you are). */
  const setAwayNote = useCallback((text) => {
    const note = String(text ?? '').slice(0, 80)
    awayNoteSetting.write(note || null)
    const ws = socket.current
    if (awayRef.current && ws?.readyState === 1) ws.send(JSON.stringify({ t: 'away', on: true, note: note || undefined }))
  }, [])

  // --- The answering machine ---

  const sendMachine = useCallback((message) => {
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify(message))
  }, [])
  /** You stopped by an away islander (`to`, their id): a missed call on their machine. */
  const knock = useCallback((to) => sendMachine({ t: 'knock', to }), [sendMachine])
  /** Leaves an away islander (`to`) a message; the server says how it went (`machineNote`). */
  const leaveMessage = useCallback((to, text) => sendMachine({ t: 'leave', to, text }), [sendMachine])
  /** Plays back your own machine (into `tape`), and marks it all heard. */
  const playTape = useCallback(() => {
    sendMachine({ t: 'tape' })
    window.setTimeout(() => sendMachine({ t: 'tapeseen' }), 500)
  }, [sendMachine])
  const deleteMessage = useCallback((id) => sendMachine({ t: 'tapedel', id }), [sendMachine])
  const blockCaller = useCallback((wallet) => sendMachine({ t: 'tapeblock', wallet }), [sendMachine])

  /** Walk as a girl or a boy. Kept for next time, and told to the server, so everyone sees it. */
  const setGender = useCallback((next) => {
    if (!GENDERS.includes(next)) return
    genderSetting.write(next)
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'look', gender: next }))
  }, [])

  /**
   * Your own look (a style text, '' for none: your id picks it all again). Kept for next time and
   * shown on your figure at once; told to the server once you pause choosing.
   */
  const setStyle = useCallback((next) => {
    const text = typeof next === 'string' && next.length <= 120 && (next === '' || STYLE_PATTERN.test(next)) ? next : null
    if (text === null) return
    styleSetting.write(text || null)
    window.clearTimeout(styleTimer.current)
    styleTimer.current = window.setTimeout(() => {
      styleTimer.current = null
      const ws = socket.current
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'look', style: text }))
    }, STYLE_SEND_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(styleTimer.current), [])

  /** Says you're 18+ (adult looks shown) or takes it back. Kept on this device. */
  const setAdult = useCallback((on) => {
    adultSetting.write(on ? '1' : null)
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'adult', on: Boolean(on) }))
  }, [])

  /** Plays an emote over your walker, and over it for everyone else. */
  const emote = useCallback(
    (id) => {
      if (!findEmote(id)) return
      show('me', 'emote', { e: id }, emoteSeconds(id))
      const ws = socket.current
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'emote', e: id }))
    },
    [show],
  )

  /** Kisses one of the club's own (`id`): the server checks you may (a drink running, 18+, right by them). */
  const kiss = useCallback(
    (id) => {
      show('me', 'emote', { e: 'kiss' }, emoteSeconds('kiss'))
      const ws = socket.current
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'kiss', id }))
    },
    [show],
  )

  /**
   * Says a line over your walker. Only a walker shown under a wallet can talk (the server drops
   * anyone else's line), so it returns false, saying nothing, until then.
   */
  const say = useCallback(
    (raw) => {
      const text = String(raw).replace(/\s+/g, ' ').trim().slice(0, SAY_MAX)
      const ws = socket.current
      if (!text || !me?.wallet || ws?.readyState !== 1) return false
      showSay('me', text)
      logLine('me', me.wallet, text)
      ws.send(JSON.stringify({ t: 'say', text }))
      return true
    },
    [showSay, me, logLine],
  )

  // --- Pets ---

  const sendPet = useCallback((message) => {
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify(message))
  }, [])
  /** Pets someone's pet, throws its ball or gives it a treat; the server says why if it can't (`petNote`). */
  const petAction = useCallback(
    (kind, id) => {
      if (['pet', 'throw', 'treat'].includes(kind)) sendPet({ t: `pet${kind}`, id })
    },
    [sendPet],
  )
  /** Your own pet: follow, stay, home, come, or a trick. */
  const petCommand = useCallback((id, c) => sendPet({ t: 'petcmd', id, c }), [sendPet])
  /** Your own pet's settings: `{ name?, profile?, home?, out?, chatAll? }`. */
  const petSetting = useCallback((id, fields) => sendPet({ t: 'petset', id, ...fields }), [sendPet])
  /** Asks how you stand with a pet (its card opened). */
  const petLook = useCallback((id) => sendPet({ t: 'petlook', id }), [sendPet])
  /** Says you just bought a pet (the site counted it): it's read and comes out with you. */
  const petSync = useCallback(() => sendPet({ t: 'petsync' }), [sendPet])
  /** Says you just bought food for a pet: its bowl is read again and it thanks you. */
  const petFed = useCallback((id) => sendPet({ t: 'petfed', id }), [sendPet])

  /** Says you just bought a drink at the club's bar (the site counted it): the server reads it and shows everyone. */
  const drank = useCallback(() => {
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'drank' }))
  }, [])

  /** Puts on another of the drinks you have running (its dance and glow). */
  const chooseDrink = useCallback((d) => {
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'usedrink', d }))
  }, [])

  /** Eats a mushroom from the patch you stand at; the server decides whether you can and what it does. */
  const eatMushroom = useCallback(() => {
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'shroom' }))
  }, [])

  /**
   * Takes the club's decks (or a place in line), leaves them, or, on them, changes the deck
   * (`set` with the fields to change) or calls a drop. The server checks you may.
   */
  const deck = useCallback((action, fields = {}) => {
    if (!['take', 'leave', 'set', 'drop'].includes(action)) return
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'deck', a: action, ...fields }))
  }, [])

  return { awayNote, setAwayNote, machineUnread, tape, machineNote, knock, leaveMessage, playTape, deleteMessage, blockCaller, deck, deckNote, drank, myDrinks, chooseDrink, kiss, eatMushroom, ate, bare, shroomNote, peopleRef, roster, me, move, showName, emote, say, shows, lines, online, away, setAway, gender, setGender, style, setStyle, adult, setAdult, localsRef, locals, localsYou, petsRef, pets, petYou, myPets, petNote, petAction, petCommand, petSetting, petLook, petSync, petFed }
}
