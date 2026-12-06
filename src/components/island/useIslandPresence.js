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
 * of your tabs is in front (each tab tells the server when it's hidden). The server's word on it
 * (`you`) is taken over, so the latest choice on any of your tabs or devices is what every switch
 * shows. `setGender('girl' | 'boy')` chooses the figure you walk as, kept in this browser for next
 * time and shared the same way; `gender` is null until you choose (your id picks meanwhile).
 * Everyone's figure and away state come with the roster.
 *
 * NEXT_PUBLIC_ISLAND_WS_URL points at the server; by default it's the site's own /island-ws (the
 * proxy forwards it), or port 3012 on this machine in development.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { clearChatToken, ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'
import { GENDERS, SAY_MAX, emoteSeconds, findEmote, saySeconds } from './islandSocial'

const HEARTBEAT_MS = 5000
const SEND_MS = 100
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

/** Whether this tab is the one in front. */
const tabVisible = () => document.visibilityState === 'visible'

const socketUrl = () => {
  if (process.env.NEXT_PUBLIC_ISLAND_WS_URL) return process.env.NEXT_PUBLIC_ISLAND_WS_URL
  if (process.env.NODE_ENV !== 'production') return `ws://${window.location.hostname}:3012/island-ws`
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/island-ws`
}

/**
 * @param {string|undefined} address the connected wallet, if any
 * @returns {{ peopleRef: object, roster: Array<{ id: string, wallet: string|null, gender: string|null, away: boolean }>, me: { id: string, wallet: string|null }|null, move: Function, showName: Function, emote: Function, say: Function, shows: Map<string, { emote?: { e: string, at: number }, say?: { text: string, at: number } }>, online: boolean, away: boolean, setAway: (on: boolean) => void, gender: 'girl'|'boy'|null, setGender: (gender: 'girl'|'boy') => void }}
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
  // Away by your own say, for this visit (the ref is what a reconnect tells the server)
  const [away, setAwayState] = useState(false)
  const awayRef = useRef(false)
  const gender = useSyncExternalStore(genderSetting.subscribe, genderSetting.read, () => null)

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
    const next = [...peopleRef.current.entries()].map(([id, person]) => ({ id, wallet: person.wallet, gender: person.gender, away: person.away }))
    setRoster((current) =>
      current.length === next.length &&
      current.every((entry, i) => entry.id === next[i].id && entry.wallet === next[i].wallet && entry.gender === next[i].gender && entry.away === next[i].away)
        ? current
        : next,
    )
  }, [])

  /**
   * How you stand, as the server has it (the latest choice of any of your tabs or devices): away
   * or not, and your figure. No figure there means none was chosen anywhere, so yours here stays.
   */
  const takeSelf = useCallback((you) => {
    if (typeof you.away === 'boolean') {
      awayRef.current = you.away
      setAwayState(you.away)
    }
    if (GENDERS.includes(you.gender)) genderSetting.write(you.gender)
  }, [])

  // The connection, opened again (with a growing wait) whenever it drops, and anew when the token changes
  useEffect(() => {
    let closed = false
    let retry = null
    let wait = 1000
    const people = peopleRef.current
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
          JSON.stringify({ t: 'hello', token: token || undefined, guest: guestId(), away: awayRef.current || undefined, visible: tabVisible(), gender: genderSetting.read() || undefined }),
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
          for (const person of message.people) people.set(person.id, { wallet: person.wallet, gender: genderOf(person), away: person.a === 1, target: person, seen: Date.now() })
          syncRoster()
          // Show up where you stand right away
          last.current.sent = ''
          if (last.current.pose) ws.send(JSON.stringify({ t: 'move', ...last.current.pose }))
        } else if (message.t === 'people') {
          const now = Date.now()
          for (const person of message.list) {
            if (person.id === myId.current) continue
            const known = people.get(person.id)
            const entry = { wallet: person.wallet, gender: genderOf(person), away: person.a === 1, target: person, seen: now }
            if (known) Object.assign(known, entry)
            else people.set(person.id, entry)
          }
          syncRoster()
        } else if (message.t === 'you') {
          takeSelf(message)
        } else if (message.t === 'gone') {
          people.delete(message.id)
          syncRoster()
        } else if (message.t === 'emote') {
          if (people.has(message.id) && findEmote(message.e)) show(message.id, 'emote', { e: message.e }, emoteSeconds(message.e))
        } else if (message.t === 'say') {
          const text = typeof message.text === 'string' ? message.text.slice(0, SAY_MAX) : ''
          if (people.has(message.id) && text) show(message.id, 'say', { text }, saySeconds(text))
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
    }
  }, [token, syncRoster, show, takeSelf])

  // Away while this tab is behind others (or the window is minimised): the server shows you away
  // only when none of your tabs is in front
  useEffect(() => {
    const onVisibility = () => {
      const ws = socket.current
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'tab', visible: tabVisible() }))
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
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
    const key = `${pose.x.toFixed(2)},${pose.y.toFixed(2)},${pose.z.toFixed(2)},${pose.f.toFixed(2)},${pose.m}`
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
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'away', on }))
  }, [])

  /** Walk as a girl or a boy. Kept for next time, and told to the server, so everyone sees it. */
  const setGender = useCallback((next) => {
    if (!GENDERS.includes(next)) return
    genderSetting.write(next)
    const ws = socket.current
    if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'look', gender: next }))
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

  /**
   * Says a line over your walker. Only a walker shown under a wallet can talk (the server drops
   * anyone else's line), so it returns false, saying nothing, until then.
   */
  const say = useCallback(
    (raw) => {
      const text = String(raw).replace(/\s+/g, ' ').trim().slice(0, SAY_MAX)
      const ws = socket.current
      if (!text || !me?.wallet || ws?.readyState !== 1) return false
      show('me', 'say', { text }, saySeconds(text))
      ws.send(JSON.stringify({ t: 'say', text }))
      return true
    },
    [show, me],
  )

  return { peopleRef, roster, me, move, showName, emote, say, shows, online, away, setAway, gender, setGender }
}
