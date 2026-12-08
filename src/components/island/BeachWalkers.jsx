'use client'

/**
 * @file components/island/BeachWalkers.jsx
 * @description Beach-goers wandering Hup Island: nine men and women, each roaming the dry land
 * round a home spot of their own (the island's regulars, who talk and remember people, are Locals).
 * One walks to a random point, stands there a while, then picks the next; they turn before they set
 * off, never step into the sea or up the volcano, and stride only while they move (the figure's
 * `userData.pace`). They're solid: they stop for you and for each other and go another way rather
 * than walk through anyone, and you bump into them (crowd.js, Walker). Everything comes from a fixed
 * seed, so every visitor sees the same people setting out from the same places. Walkers far from the
 * camera are neither drawn nor animated.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { buildGlobeProp, disposeGlobeProp } from './propKit'
import { footingAt, insideSolid, mainInland } from './terrain'
import { CROWD, VISITOR } from './crowd'

const COUNT = 9
// Half a walker's width, kept between them and anything solid
const WAIST = 0.35
// Room kept round anyone's middle (yours, another walker's); stopped short of someone, they wait
// this long and go another way
const SPACE = 0.8
const GIVE_WAY = 1.2
// Metres a second, matched to the stride so the feet don't slide
const SPEED = 0.95
// How far from home a walker strays
const ROAM = 24
// Beyond this from the camera a walker is too small to matter
const FAR = 70

/** A small seeded random stream (mulberry32), returning 0–1. */
const seeded = (seed) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The shortest turn from angle a to angle b. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/**
 * Ground a walker may stand on: the main island, clear of the waterline, below the volcano's slopes
 * and out of the island's solid things (the waterfall and its pool, the statue), which they walk round
 * the way visitors do.
 */
const dryGround = (x, z) => {
  if (mainInland(x, z) < 2.5 || insideSolid(x, z, WAIST)) return null
  const footing = footingAt(x, z)
  if (!footing || footing.swim || footing.y < 0.08 || footing.y > 3.5) return null
  return footing.y
}

/** Who walks the island and where each one calls home, the same for everyone. */
const WALKERS = (() => {
  const random = seeded(20261206)
  const list = []
  for (let tries = 0; list.length < COUNT && tries < 2000; tries++) {
    const angle = random() * Math.PI * 2
    const r = 8 + random() * 54
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    if (dryGround(x, z) === null) continue
    // Spread the homes out, so nobody starts in a crowd
    if (list.some((other) => Math.hypot(other.home.x - x, other.home.z - z) < 12)) continue
    const i = list.length
    list.push({ type: i % 2 ? 'beachMan' : 'beachWoman', variant: Math.floor(i / 2) % 3, seed: 101 + i * 17, home: { x, z } })
  }
  return list
})()

function Wanderer({ type, variant, seed, home }) {
  const built = useMemo(() => buildGlobeProp(type, { variant, seed }), [type, variant, seed])
  useEffect(() => () => built && disposeGlobeProp(built.object), [built])
  const group = useRef(null)
  const state = useRef(null)
  // Where this walker stands, for you and the other walkers to bump into
  const spot = useMemo(() => ({ target: { x: home.x, y: dryGround(home.x, home.z) ?? 0, z: home.z } }), [home])
  useEffect(() => {
    CROWD.set(seed, spot)
    return () => {
      CROWD.delete(seed)
    }
  }, [seed, spot])

  /** Whether a step to (x, z) would bring them into you or another walker (stepping away never does). */
  const blocked = (s, x, z) => {
    const into = (other) => {
      const gap = Math.hypot(other.x - x, other.z - z)
      return gap < SPACE && gap < Math.hypot(other.x - s.x, other.z - s.z)
    }
    if (VISITOR.known && into(VISITOR)) return true
    for (const [id, other] of CROWD) if (id !== seed && into(other.target)) return true
    return false
  }

  // Somewhere new to walk to, within reach of home; home itself if nowhere else will do
  const nextTarget = (s) => {
    for (let k = 0; k < 12; k++) {
      const angle = s.random() * Math.PI * 2
      const r = 4 + s.random() * ROAM
      const x = home.x + Math.cos(angle) * r
      const z = home.z + Math.sin(angle) * r
      if (dryGround(x, z) !== null) return { x, z }
    }
    return { x: home.x, z: home.z }
  }

  useFrame(({ camera, clock }, delta) => {
    const g = group.current
    if (!g || !built) return
    const dt = Math.min(delta, 0.1)
    if (!state.current) {
      const random = seeded(seed * 7919)
      state.current = { x: home.x, z: home.z, facing: random() * Math.PI * 2, target: null, wait: random() * 5, random }
    }
    const s = state.current
    const pace = built.object.userData.pace
    if (s.wait > 0) {
      s.wait -= dt
      if (pace) pace.amount = 0
    } else {
      s.target ??= nextTarget(s)
      const dx = s.target.x - s.x
      const dz = s.target.z - s.z
      if (Math.hypot(dx, dz) < 0.4) {
        // Arrived: stand a while before the next stroll
        s.target = null
        s.wait = 2 + s.random() * 7
        if (pace) pace.amount = 0
      } else {
        const turn = turnBetween(s.facing, Math.atan2(dx, dz))
        s.facing += turn * Math.min(1, dt * 3.5)
        // Walk the way they face, slowing through a sharp turn, so they turn before setting off
        const along = Math.max(0, Math.cos(turn))
        const step = SPEED * dt * along
        const nx = s.x + Math.sin(s.facing) * step
        const nz = s.z + Math.cos(s.facing) * step
        if (dryGround(nx, nz) === null) {
          // The sea, or too steep: think again
          s.target = null
          s.wait = 0.6
        } else if (blocked(s, nx, nz)) {
          // Someone in the way: stop, give way a moment, then go somewhere else
          s.target = null
          s.wait = GIVE_WAY
          if (pace) pace.amount = 0
        } else {
          s.x = nx
          s.z = nz
        }
        if (pace) pace.amount = along > 0.25 ? 1 : 0.35
      }
    }
    const near = camera.position.distanceToSquared(g.position) < FAR * FAR
    g.visible = near
    g.position.set(s.x, dryGround(s.x, s.z) ?? g.position.y, s.z)
    g.rotation.y = s.facing
    Object.assign(spot.target, { x: s.x, y: g.position.y, z: s.z })
    if (near) for (const animate of built.animators) animate(clock.elapsedTime, delta)
  })

  if (!built) return null
  return (
    <group ref={group} position={[home.x, dryGround(home.x, home.z) ?? 0, home.z]}>
      <primitive object={built.object} />
    </group>
  )
}

export default function BeachWalkers() {
  return WALKERS.map((walker) => <Wanderer key={walker.seed} {...walker} />)
}
