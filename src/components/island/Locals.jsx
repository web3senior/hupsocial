'use client'

/**
 * @file components/island/Locals.jsx
 * @description The island's regulars (localsWorld) as their brain in the presence server
 * (server/islandLocals.mjs) has them, for everyone alike: islander figures like the players', each
 * gliding toward the last position the server sent with a stroll's easy stride, their name and what
 * they do on their tag, their speech bubbles in pale sea blue so nobody takes them for a player's,
 * and their emotes (a wave hello, a laugh, Kai sunbathing). A tap on one opens their card.
 */

import { useCallback, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Person } from './Walker'
import { advanceStride, followWalker } from './islanderGait'
import { findLocal, localY } from './localsWorld'

function Local({ local, localsRef, emote, says, onPick }) {
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const pose = useRef(null)
  const pick = useCallback(() => onPick?.(local.id), [onPick, local.id])

  useFrame((_, delta) => {
    const target = localsRef.current.get(local.id)?.target
    if (!target || !body.current) return
    if (!pose.current) pose.current = { x: target.x, y: target.y, z: target.z, f: target.f }
    const p = pose.current
    const distance = followWalker(p, target, delta)
    advanceStride(stride.current, distance, delta, false)
    body.current.position.set(p.x, localY(p.x, p.z), p.z)
    body.current.rotation.set(0, p.f, 0)
  })

  return <Person name={`${local.name} · ${local.role}`} seed={local.id} gender={local.gender} style={local.style} body={body} stride={stride} objectName={`local:${local.id}`} emote={emote} says={says} voice="local" onPick={onPick ? pick : null} />
}

/**
 * @param {{ ids: string[], localsRef: { current: Map<string, { target: { x: number, z: number, f: number, a: string } }> }, shows: Map, muted?: Set<string>, onPick?: ((id: string) => void)|null }} props
 * `ids` are the regulars the server says are about; anyone you muted shows no bubbles.
 */
export default function Locals({ ids, localsRef, shows, muted = new Set(), onPick = null }) {
  return ids.map((id) => {
    const local = findLocal(id)
    if (!local) return null
    const show = shows.get(id)
    return <Local key={id} local={local} localsRef={localsRef} emote={show?.emote ?? null} says={muted.has(id) ? null : (show?.says ?? null)} onPick={onPick} />
  })
}
