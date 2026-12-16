'use client'

/**
 * @file components/island/PondLife.jsx
 * @description Life in the waterfall's pool, in the island's toon look: notched lily pads bobbing on
 * the water (a few with a pink flower), chubby yellow frogs with blushing cheeks that sit on the pads
 * and the rim stones and hop from one to another (tap one and it hops on the spot and says something),
 * and orange fish circling under the surface, now
 * and then one leaping out and back. Drawn in the waterfall's own frame (Waterfall), with the pool's
 * surface at `poolY`. Each visitor's frogs and fish move on their own: it is scenery, not shared.
 *
 * Time here is the pond's own, summed from clamped frame deltas: the canvas's clock is reset to 0
 * whenever the island is hidden (frameloop 'never'), which used to leave frogs waiting on a time
 * that would not come round again, or spinning wildly through a turn that "started in the future".
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { outline, toon } from './toon'
import { SEA_UNIFORMS } from './daylight'
import { SpeechStack } from './Walker'

// --- Lily pads: [x, z, radius, flower] ---

const PADS = [
  [-1.9, 0.6, 0.5, true],
  [1.6, 1.2, 0.46, false],
  [-0.6, 2.2, 0.55, false],
  [2.3, -0.4, 0.4, true],
  [-2.4, -0.9, 0.42, false],
  [0.7, 0.3, 0.38, false],
]
const PAD_GREEN = '#8cc152'
const FLOWER_PINK = '#ff9cc2'

// --- Frogs ---

const FROG_YELLOW = '#f2c14e'
const FROG_CHEEK = '#f59a6b'
const FROG_INK = '#3b2418'
const FROG_THROAT = '#fbe6a6'
// Each frog's size: the little one about 20 cm across, two a bit bigger
const FROG_SIZES = [0.5, 0.68, 0.8]
// How long a frog sits before hopping on (seconds, least and most). Before a hop it turns to face
// where it is going and crouches; the hop itself is slow and low
const SIT_MIN = 4
const SIT_MAX = 10
// The turn takes longer the further round it goes: a little shuffle at least, and this long for a
// half turn, so a frog turning to face behind it shuffles round instead of spinning
const TURN_MIN_S = 0.6
const TURN_HALF_S = 2.2
const CROUCH_S = 0.35
const HOP_S = 1.1
const HOP_HEIGHT = 0.28
// A frog only hops to a perch this close (metres), picking among the best few: near ones, and
// mostly ones roughly ahead of it (each radian it would have to turn counts as this many metres)
const HOP_REACH = 2.6
const TURN_COST = 0.8
// Going straight back to the perch it just left counts as this many metres more, so frogs roam
const BACK_COST = 1.6
// How far the body pitches in the air (nose up leaving, nose down landing), in radians
const HOP_PITCH = 0.32
// A blink every so often (seconds apart, and how long the eyes stay shut), and the throat puffing
// twice in a croak now and then
const BLINK_EVERY = 4.3
const BLINK_S = 0.14
const CROAK_EVERY = 7
const CROAK_S = 0.7
// The longest frame step the pond takes, so a stalled tab doesn't jump everything forward
const MAX_STEP = 0.1
// Tapped: a happy little hop on the spot (seconds, metres), and a line said for a few seconds
const HAPPY_S = 0.5
const HAPPY_HEIGHT = 0.12
const SAY_MS = 3200
// What a tapped frog might say: fixed lines, picked at random (no two the same in a row)
const FROG_LINES = [
  'Ribbit!',
  'Ribbit ribbit!',
  'Croak… hello there.',
  'Got any flies?',
  'The water is lovely today.',
  "Shh, the fish are napping.",
  'I like this lily pad.',
  'Hop hop!',
  "Don't tell the dogs I'm here.",
  'Listen to the waterfall…',
  'Boop! You found me.',
  'Ribbit. That means hi.',
]

// --- Fish ---

const FISH = [
  { radius: 1.2, speed: 0.55, phase: 0, color: '#ff8a3d' },
  { radius: 1.9, speed: -0.4, phase: 2.1, color: '#ffb347' },
  { radius: 2.4, speed: 0.32, phase: 4.2, color: '#ff7b6b' },
  { radius: 1.6, speed: -0.6, phase: 5.3, color: '#ff8a3d' },
]
const FISH_DEPTH = 0.14
const LEAP_S = 0.9
const LEAP_HEIGHT = 0.55

/** A seeded random, so each piece of life gets its own steady rhythm. */
const seeded = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A toon shape with its ink outline. */
function Part({ geometry, color, position, scale, rotation, line = true }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color)} castShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/** One lily pad: a thin disc with its notch, and maybe a flower. */
function Pad({ pad: [x, z, radius, flower], poolY, geometry, index }) {
  const ref = useRef(null)
  useFrame(() => {
    if (ref.current) ref.current.position.y = poolY + 0.02 + Math.sin(SEA_UNIFORMS.uTime.value * 1.3 + index * 1.9) * 0.012
  })
  return (
    <group ref={ref} position={[x, poolY + 0.02, z]} rotation-y={index * 2.4}>
      <Part geometry={geometry.pad} color={PAD_GREEN} scale={[radius, 1, radius]} />
      {flower && (
        <group position={[radius * 0.25, 0.05, -radius * 0.2]}>
          <Part geometry={geometry.petals} color={FLOWER_PINK} scale={[0.14, 0.12, 0.14]} />
          <mesh geometry={geometry.ball} material={toon('#ffe27a')} position-y={0.06} scale={0.04} />
        </group>
      )}
    </group>
  )
}

/**
 * A frog: a round yellow body, eye bumps with dark eyes, blushing cheeks, a pale throat, two front
 * feet and folded back legs. `hold(kind, k)` gives the ref for each piece that moves: the eyes (to
 * blink), the throat (to puff) and the back legs (to kick out on a hop).
 */
function FrogBody({ geometry, hold }) {
  return (
    <>
      <Part geometry={geometry.ball} color={FROG_YELLOW} position={[0, 0.13, 0]} scale={[0.2, 0.15, 0.18]} />
      <group ref={hold('throat')} position={[0, 0.085, 0.14]}>
        <mesh geometry={geometry.ball} material={toon(FROG_THROAT)} scale={[0.075, 0.045, 0.045]} />
      </group>
      {[-1, 1].map((side, k) => (
        <group key={side}>
          <Part geometry={geometry.ball} color={FROG_YELLOW} position={[side * 0.085, 0.26, 0.06]} scale={0.06} />
          <group ref={hold('eyes', k)} position={[side * 0.088, 0.27, 0.112]}>
            <mesh geometry={geometry.ball} material={toon(FROG_INK)} scale={0.022} />
          </group>
          <mesh geometry={geometry.ball} material={toon(FROG_CHEEK)} position={[side * 0.12, 0.15, 0.15]} scale={[0.04, 0.025, 0.012]} />
          <Part geometry={geometry.ball} color={FROG_YELLOW} position={[side * 0.08, 0.03, 0.13]} scale={[0.05, 0.03, 0.06]} />
          {/* A back leg, hinged at the hip: folded along the side when sitting, swung back on a hop */}
          <group ref={hold('legs', k)} position={[side * 0.15, 0.07, -0.06]}>
            <Part geometry={geometry.ball} color={FROG_YELLOW} position={[0, -0.01, -0.02]} scale={[0.06, 0.055, 0.09]} />
            <Part geometry={geometry.ball} color={FROG_YELLOW} position={[side * 0.02, -0.05, 0.05]} scale={[0.045, 0.02, 0.07]} />
          </group>
        </group>
      ))}
    </>
  )
}

/** Ease in and out, over 0..1 only: a time outside that range never overshoots. */
const smooth = (t) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}
/** The shortest turn from one bearing to another, in radians. */
const turnBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

/**
 * The frogs. Each sits on a perch, breathing, then picks a free perch close by, turns slowly to face
 * it, crouches, and makes one slow low hop, squashing softly as it lands.
 */
function Frogs({ perches, geometry }) {
  const bodies = useRef([])
  const shapes = useRef([])
  // Each frog's moving pieces (eyes, throat, back legs), filled in by FrogBody
  const parts = useRef(FROG_SIZES.map(() => ({ eyes: [], legs: [], throat: null })))
  // The pond's own clock (see the file's note): it only ever moves forward, a little each frame
  const clock = useRef(0)
  const gl = useThree((three) => three.gl)
  // Each frog's lines over its head ([{ text, at, until }]), and the timers that clear them
  const [says, setSays] = useState(() => FROG_SIZES.map(() => []))
  const timers = useRef([])
  const lastLine = useRef(null)
  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer)
      gl.domElement.style.cursor = ''
    },
    [gl],
  )
  const state = useMemo(() => {
    const random = seeded(4242)
    return FROG_SIZES.map((size, i) => ({
      size,
      at: (i * 3) % perches.length,
      to: null,
      // The perch it came from, which it is slow to go straight back to
      prev: null,
      // When the turn toward the next perch began, and how long it takes; the crouch and hop follow it
      started: 0,
      turnS: TURN_MIN_S,
      next: SIT_MIN + random() * (SIT_MAX - SIT_MIN),
      facing: random() * Math.PI * 2,
      turnFrom: 0,
      turnTo: 0,
      landed: -10,
      happy: -10,
      random,
    }))
  }, [perches])

  /** A tap: the frog hops on the spot and says a line (not the one just said by any frog). */
  const tap = (i) => (event) => {
    event.stopPropagation()
    if (event.delta > 8) return
    state[i].happy = -1
    const choices = FROG_LINES.filter((line) => line !== lastLine.current)
    const text = choices[Math.floor(Math.random() * choices.length)]
    lastLine.current = text
    const at = Date.now()
    const line = { text, at, until: at + SAY_MS }
    setSays((current) => current.map((lines, k) => (k === i ? [...lines.filter((old) => old.until > at).slice(-1), line] : lines)))
    timers.current.push(
      window.setTimeout(() => setSays((current) => current.map((lines) => lines.filter((old) => old.until > Date.now()))), SAY_MS + 100),
    )
  }
  /** The ref for one of frog i's moving pieces: its throat, or eye or back leg k. */
  const hold = (i, kind, k) => (group) => {
    const piece = parts.current[i]
    if (kind === 'throat') piece.throat = group
    else piece[kind][k] = group
  }
  const hover = (on) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = on ? 'pointer' : ''
  }

  useFrame((_, delta) => {
    clock.current += Math.min(Math.max(delta, 0), MAX_STEP)
    const time = clock.current
    state.forEach((frog, i) => {
      const body = bodies.current[i]
      const shape = shapes.current[i]
      if (!body || !shape) return
      // Back legs folded unless the hop below kicks them out; no pitch unless in the air
      let kick = 0
      shape.rotation.x = 0
      // A tap marks `happy` -1; the hop starts on this frame's clock
      if (frog.happy === -1) frog.happy = time
      if (frog.to === null && time >= frog.next) {
        // A perch close by that no other frog is on or bound for: one of the best three, near and
        // roughly ahead
        const from = perches[frog.at]
        const taken = new Set(state.flatMap((other) => [other.at, other.to]))
        const near = perches
          .map((perch, k) => {
            const d = Math.hypot(perch.x - from.x, perch.z - from.z)
            const turn = turnBetween(frog.facing, Math.atan2(perch.x - from.x, perch.z - from.z))
            return { k, d, turn, cost: d + Math.abs(turn) * TURN_COST + (k === frog.prev ? BACK_COST : 0) }
          })
          .filter(({ k, d }) => !taken.has(k) && d > 0.05 && d < HOP_REACH)
          .sort((a, b) => a.cost - b.cost)
          .slice(0, 3)
        if (near.length) {
          const pick = near[Math.floor(frog.random() * near.length)]
          frog.to = pick.k
          frog.started = time
          frog.turnFrom = frog.facing
          frog.turnTo = frog.facing + pick.turn
          frog.turnS = TURN_MIN_S + (Math.abs(pick.turn) / Math.PI) * (TURN_HALF_S - TURN_MIN_S)
        } else {
          frog.next = time + SIT_MIN
        }
      }
      const from = perches[frog.at]
      const breath = Math.sin(time * 1.8 + i) * 0.025
      if (frog.to === null) {
        // Sitting: a soft squash just after landing, then slow breathing; a happy hop when tapped
        const happy = (time - frog.happy) / HAPPY_S
        const lift = happy >= 0 && happy < 1 ? Math.sin(happy * Math.PI) * HAPPY_HEIGHT * frog.size * 2 : 0
        body.position.set(from.x, from.y + lift, from.z)
        const since = time - frog.landed
        const squash = since < 0.4 ? Math.sin((since / 0.4) * Math.PI) * 0.14 : 0
        shape.scale.setScalar(frog.size)
        shape.scale.y *= 1 - squash + breath + (lift > 0 ? 0.06 : 0)
        shape.scale.x *= 1 + squash * 0.5
        shape.scale.z *= 1 + squash * 0.5
      } else {
        const to = perches[frog.to]
        const elapsed = time - frog.started
        const hopAt = frog.turnS + CROUCH_S
        shape.scale.setScalar(frog.size)
        if (elapsed < frog.turnS) {
          // Turning on the spot to face the next perch
          frog.facing = frog.turnFrom + (frog.turnTo - frog.turnFrom) * smooth(elapsed / frog.turnS)
          body.position.set(from.x, from.y, from.z)
          shape.scale.y *= 1 + breath
        } else if (elapsed < hopAt) {
          // Crouching, gathering for the hop, nose dipping a little
          frog.facing = frog.turnTo
          const gather = Math.sin(((elapsed - frog.turnS) / CROUCH_S) * Math.PI * 0.5)
          const crouch = gather * 0.16
          body.position.set(from.x, from.y, from.z)
          shape.scale.y *= 1 - crouch
          shape.scale.x *= 1 + crouch * 0.4
          shape.scale.z *= 1 + crouch * 0.4
          shape.rotation.x = gather * 0.12
        } else {
          // The hop: eased along the ground, a low arc up, stretched a little in the air; the back
          // legs kick out at take-off and fold back in before landing, the nose up leaving and down
          // coming in
          const t = Math.min(1, (elapsed - hopAt) / HOP_S)
          const along = smooth(t)
          body.position.set(
            from.x + (to.x - from.x) * along,
            from.y + (to.y - from.y) * along + 4 * HOP_HEIGHT * t * (1 - t),
            from.z + (to.z - from.z) * along,
          )
          const stretch = Math.sin(t * Math.PI)
          shape.scale.y *= 1 + stretch * 0.08
          shape.scale.x *= 1 - stretch * 0.05
          shape.scale.z *= 1 - stretch * 0.05
          shape.rotation.x = (t - 0.5) * 2 * HOP_PITCH
          kick = (1 - smooth(t * 1.6)) * (t < 0.12 ? t / 0.12 : 1)
          if (t >= 1) {
            frog.prev = frog.at
            frog.at = frog.to
            frog.to = null
            frog.landed = time
            frog.next = time + SIT_MIN + frog.random() * (SIT_MAX - SIT_MIN)
          }
        }
      }
      shape.rotation.y = frog.facing
      // The pieces that move on their own: legs, a blink now and then, the throat puffing in a croak
      // (and straight away when tapped)
      const piece = parts.current[i]
      piece.legs.forEach((leg) => {
        if (!leg) return
        leg.rotation.x = kick * 1.4
        leg.scale.z = 1 + kick * 0.5
      })
      const blink = (time + i * 1.7) % (BLINK_EVERY + i * 0.6) < BLINK_S ? 0.15 : 1
      piece.eyes.forEach((eye) => eye && eye.scale.set(1, blink, 1))
      if (piece.throat) {
        const croak = (time + i * 2.9) % CROAK_EVERY
        const tapped = time - frog.happy
        const phase = frog.to === null ? (tapped >= 0 && tapped < CROAK_S ? tapped : croak) : CROAK_S
        const puff = phase < CROAK_S ? Math.abs(Math.sin((phase / CROAK_S) * Math.PI * 2)) : 0
        piece.throat.scale.set(1 + puff * 0.7, 1 + puff * 0.9, 1 + puff * 1.3)
      }
    })
  })

  return state.map((frog, i) => (
    <group key={i} ref={(group) => (bodies.current[i] = group)}>
      <group ref={(group) => (shapes.current[i] = group)} scale={frog.size} rotation-order="YXZ">
        <FrogBody geometry={geometry} hold={(kind, k) => hold(i, kind, k)} />
      </group>
      {/* A bigger, invisible target than the frog itself, so it's easy to tap */}
      <mesh position-y={0.15} onClick={tap(i)} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        <sphereGeometry args={[0.32, 8, 6]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {says[i].length > 0 && <SpeechStack lines={says[i]} y={0.35 * frog.size + 0.18} variant="frog" />}
    </group>
  ))
}

/** One fish circling under the surface, its tail beating, now and then leaping out and back. */
function Fish({ fish, poolY, geometry, index }) {
  const body = useRef(null)
  const tail = useRef(null)
  const leap = useRef({ next: 5 + index * 3.7, started: -10, random: seeded(77 + index) })
  // The pond's own clock, as the frogs keep it
  const clock = useRef(0)
  useFrame((_, delta) => {
    const group = body.current
    if (!group) return
    clock.current += Math.min(Math.max(delta, 0), MAX_STEP)
    const time = clock.current
    const angle = fish.phase + time * fish.speed
    const x = Math.cos(angle) * fish.radius
    const z = 0.4 + Math.sin(angle) * fish.radius * 0.8
    const state = leap.current
    if (time >= state.next) {
      state.started = time
      state.next = time + 8 + state.random() * 10
    }
    const t = (time - state.started) / LEAP_S
    const leaping = t >= 0 && t <= 1
    const lift = leaping ? 4 * (LEAP_HEIGHT + FISH_DEPTH) * t * (1 - t) : 0
    group.position.set(x, poolY - FISH_DEPTH + lift, z)
    // Heading along the circle, nose up as it leaves the water and down as it dives back
    group.rotation.set(leaping ? (0.5 - t) * -1.6 : 0, Math.atan2(-Math.sin(angle) * Math.sign(fish.speed), Math.cos(angle) * 0.8 * Math.sign(fish.speed)), 0)
    if (tail.current) tail.current.rotation.y = Math.sin(time * (leaping ? 18 : 9) + index) * 0.45
  })
  return (
    <group ref={body} rotation-order="YXZ">
      <Part geometry={geometry.ball} color={fish.color} scale={[0.07, 0.06, 0.17]} />
      <mesh geometry={geometry.ball} material={toon('#fff6ee')} position={[0, 0.035, 0.03]} scale={[0.04, 0.025, 0.07]} />
      <group ref={tail} position={[0, 0, -0.15]}>
        <Part geometry={geometry.tail} color={fish.color} position={[0, 0, -0.06]} rotation={[Math.PI / 2, 0, 0]} scale={[0.02, 0.1, 0.07]} />
      </group>
    </group>
  )
}

/**
 * @param {{ poolY: number, stones: Array<{x: number, y: number, z: number}> }} props the water's
 *   height, and the tops of the rim stones a frog may sit on
 */
export default function PondLife({ poolY, stones }) {
  const geometry = useMemo(
    () => ({
      // A pad: a thin disc with a wedge cut out
      pad: new THREE.CylinderGeometry(1, 1, 0.04, 28, 1, false, 0.35, Math.PI * 2 - 0.7),
      petals: new THREE.ConeGeometry(1, 1, 6),
      ball: new THREE.SphereGeometry(1, 16, 12),
      tail: new THREE.ConeGeometry(1, 1, 3),
    }),
    [],
  )
  const perches = useMemo(
    () => [...PADS.map(([x, z]) => ({ x, y: poolY + 0.04, z })), ...stones],
    [poolY, stones],
  )
  return (
    <>
      {PADS.map((pad, i) => (
        <Pad key={i} pad={pad} poolY={poolY} geometry={geometry} index={i} />
      ))}
      <Frogs perches={perches} geometry={geometry} />
      {FISH.map((fish, i) => (
        <Fish key={i} fish={fish} poolY={poolY} geometry={geometry} index={i} />
      ))}
    </>
  )
}
