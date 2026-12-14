'use client'

/**
 * @file components/island/People.jsx
 * @description Everyone else on the island, from live presence (useIslandPresence): each one a
 * beach-goer like you, gliding toward the last position the server sent so ten updates a second
 * still look like smooth walking, legs swinging while they move, and anyone down at swimming depth
 * drawn swimming, as the girl or boy they chose to be, dozing under a 💤 while they're away.
 * Names come from their profile; an islander who hasn't signed in shows as "Islander". Their
 * emotes, speech bubbles and magic mushrooms play over them (a muted islander's bubbles don't), and a tap on one
 * opens who they are (`onPick`).
 */

import { useCallback, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useProfile } from '@/hooks/useProfile'
import { Person } from './Walker'
import { SWIM_Y } from './terrain'
import { VESSELS } from './boatWorld'

// Further than this in one update is a jump (a "My island" or map trip): snap instead of gliding
const SNAP = 12

/** The shortest turn from angle a to angle b. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

function OtherPerson({ id, wallet, gender, style, adult, away, peopleRef, crown, emote, says, effect, drink = null, onPick }) {
  const { profile } = useProfile(wallet || undefined)
  const name = wallet ? profile?.username || profile?.name || `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : 'Islander'
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const pose = useRef(null)
  const pick = useCallback(() => onPick?.(id), [onPick, id])
  // The boat they're in, if any (`v` on their moves), drawn under them
  const [vessel, setVessel] = useState(null)
  const vesselRef = useRef(null)

  useFrame((_, delta) => {
    const person = peopleRef.current.get(id)
    if (!person || !body.current) return
    const target = person.target
    if (!pose.current) pose.current = { x: target.x, y: target.y, z: target.z, f: target.f }
    const p = pose.current
    const gap = Math.hypot(target.x - p.x, target.z - p.z)
    const k = gap > SNAP ? 1 : Math.min(1, delta * 9)
    p.x += (target.x - p.x) * k
    p.y += (target.y - p.y) * k
    p.z += (target.z - p.z) * k
    p.f += turnBetween(p.f, target.f) * Math.min(1, delta * 10)
    const s = stride.current
    const boat = VESSELS.has(target.v) ? target.v : null
    if (boat !== vesselRef.current) {
      vesselRef.current = boat
      setVessel(boat)
      s.row = boat ? 1 : 0
    }
    if (boat) {
      // Rowing while they move; the stroke at its own pace, as theirs is
      s.rowing = Boolean(target.m)
      if (s.rowing) s.phase += delta * 4
      s.amount = 0
      s.swim = 0
      body.current.position.set(p.x, p.y, p.z)
      body.current.rotation.set(0, p.f, 0)
      return
    }
    s.amount = target.m || gap > 0.08 ? Math.min(1, s.amount + delta * 6) : Math.max(0, s.amount - delta * 4)
    // Nobody wades this deep, so a pose this low is someone swimming
    const swimming = target.y < SWIM_Y + 0.25
    s.swim = THREE.MathUtils.damp(s.swim ?? 0, Number(swimming), 6, delta)
    s.phase += delta * (swimming ? 4.5 : 9) * s.amount
    body.current.position.set(p.x, p.y, p.z)
    body.current.rotation.set(0, p.f, 0)
  })

  return <Person name={name} seed={wallet ?? id} gender={gender} style={style} adult={adult} away={away} body={body} stride={stride} objectName={`person:${id}`} crown={crown} emote={emote} says={says} effect={effect} drink={drink} onPick={onPick ? pick : null} vessel={vessel} />
}

/**
 * @param {{ roster: Array<{ id: string, wallet: string|null, gender: string|null, style: string|null, away: boolean }>, peopleRef: object, champion: string|null, shows?: Map, muted?: Set<string>, onPick?: (id: string) => void }} props
 */
export default function People({ roster, peopleRef, adult = false, champion = null, shows = new Map(), muted = new Set(), onPick = null }) {
  return roster.map((person) => {
    const show = shows.get(person.id)
    return (
      <OtherPerson
        key={person.id}
        id={person.id}
        wallet={person.wallet}
        gender={person.gender}
        style={person.style}
        adult={adult}
        away={person.away}
        peopleRef={peopleRef}
        crown={Boolean(champion && person.wallet === champion)}
        emote={show?.emote ?? null}
        says={muted.has(person.id) ? null : (show?.says ?? null)}
        effect={show?.effect ?? null}
        drink={show?.drink ?? null}
        onPick={onPick}
      />
    )
  })
}
