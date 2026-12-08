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
import { findLocal, localY } from './localsWorld'

// Further than this in one update is a jump (the server restarted): snap instead of gliding
const SNAP = 12
// A stroll's shorter steps: radians of stride per metre covered, at this share of a full stride,
// so the feet keep pace with the ground instead of sliding
const STRIDE_PER_METRE = 4.3
const STROLL = 0.7

const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

function Local({ local, localsRef, emote, says, onPick }) {
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const pose = useRef(null)
  const pick = useCallback(() => onPick?.(local.id), [onPick, local.id])

  useFrame((_, delta) => {
    const target = localsRef.current.get(local.id)?.target
    if (!target || !body.current) return
    const step = Math.min(delta, 0.1)
    if (!pose.current) pose.current = { x: target.x, z: target.z, f: target.f }
    const p = pose.current
    const gap = Math.hypot(target.x - p.x, target.z - p.z)
    const k = gap > SNAP ? 1 : Math.min(1, step * 8)
    const moved = gap > SNAP ? 0 : gap * k
    p.x += (target.x - p.x) * k
    p.z += (target.z - p.z) * k
    p.f += turnBetween(p.f, target.f) * Math.min(1, step * 9)
    const s = stride.current
    s.amount = target.a === 'walk' || moved > step * 0.3 ? Math.min(STROLL, s.amount + step * 4) : Math.max(0, s.amount - step * 4)
    s.phase += moved * STRIDE_PER_METRE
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
