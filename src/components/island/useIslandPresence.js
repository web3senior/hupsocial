/**
 * @file components/island/useIslandPresence.js
 * @description The browser side of Hup Island's live presence (server/islandPresence.mjs): one
 * WebSocket that sends where you are and hears where everyone else is. Positions arrive about ten
 * times a second; they go into a ref the 3D scene reads every frame, so React only re-renders when
 * someone arrives or leaves. A chat sign-in token, if you hold one, shows you under your wallet;
 * `showName()` signs one in for a visitor who wants their name over their head.
 * Several tabs (or devices) of one person are one walker: the server keys it by wallet, or by this
 * browser's own id for a visitor without one, and each tab hides that walker as itself.
 *
 * NEXT_PUBLIC_ISLAND_WS_URL points at the server; by default it's the site's own /island-ws (the
 * proxy forwards it), or port 3012 on this machine in development.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'

const HEARTBEAT_MS = 5000
const SEND_MS = 100
const GUEST_KEY = 'hup:island-guest'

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

const socketUrl = () => {
  if (process.env.NEXT_PUBLIC_ISLAND_WS_URL) return process.env.NEXT_PUBLIC_ISLAND_WS_URL
  if (process.env.NODE_ENV !== 'production') return `ws://${window.location.hostname}:3012/island-ws`
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/island-ws`
}

/**
 * @param {string|undefined} address the connected wallet, if any
 * @returns {{ peopleRef: object, roster: Array<{ id: string, wallet: string|null }>, me: { id: string, wallet: string|null }|null, move: Function, showName: Function, online: boolean }}
 */
export default function useIslandPresence(address, signMessageAsync, chainId) {
  // Everyone else, by id: { wallet, target: {x,y,z,f,m}, seen } — read by the scene each frame
  const peopleRef = useRef(new Map())
  const [roster, setRoster] = useState([])
  const [me, setMe] = useState(null)
  const [online, setOnline] = useState(false)
  // The chat sign-in token, if this wallet holds one: one made here or in the Chat dock is picked up at once
  const token = useSyncExternalStore(
    subscribeChatToken,
    () => (address ? readChatToken(address) : null),
    () => null,
  )
  const socket = useRef(null)
  const myId = useRef(null)
  const last = useRef({ pose: null, sentAt: 0, sent: '' })

  // Who's around changed: re-render the roster only when the set of ids did
  const syncRoster = useCallback(() => {
    const next = [...peopleRef.current.entries()].map(([id, person]) => ({ id, wallet: person.wallet }))
    setRoster((current) => (current.length === next.length && current.every((entry, i) => entry.id === next[i].id && entry.wallet === next[i].wallet) ? current : next))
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
        ws.send(JSON.stringify({ t: 'hello', token: token || undefined, guest: guestId() }))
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
          setMe(message.you)
          setOnline(true)
          people.clear()
          for (const person of message.people) people.set(person.id, { wallet: person.wallet, target: person, seen: Date.now() })
          syncRoster()
          // Show up where you stand right away
          last.current.sent = ''
          if (last.current.pose) ws.send(JSON.stringify({ t: 'move', ...last.current.pose }))
        } else if (message.t === 'people') {
          const now = Date.now()
          for (const person of message.list) {
            if (person.id === myId.current) continue
            const known = people.get(person.id)
            if (known) Object.assign(known, { wallet: person.wallet, target: person, seen: now })
            else people.set(person.id, { wallet: person.wallet, target: person, seen: now })
          }
          syncRoster()
        } else if (message.t === 'gone') {
          people.delete(message.id)
          syncRoster()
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
  }, [token, syncRoster])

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
    const key = `${pose.x.toFixed(2)},${pose.y.toFixed(2)},${pose.z.toFixed(2)},${pose.f.toFixed(2)},${pose.m},${pose.s ?? 0}`
    if (key === last.current.sent || now - last.current.sentAt < SEND_MS) return
    last.current.sent = key
    last.current.sentAt = now
    ws.send(JSON.stringify({ t: 'move', ...pose }))
  }, [])

  /** Sign in once (the chat sign-in) so others see your name instead of "Islander". */
  const showName = useCallback(async () => {
    if (address) await ensureChatSession(address, signMessageAsync, chainId)
  }, [address, signMessageAsync, chainId])

  return { peopleRef, roster, me, move, showName, online }
}
