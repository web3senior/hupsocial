'use client'

/**
 * @file components/island/Pets.jsx
 * @description People's own pets on the island, as their brains in the presence server
 * (server/islandPets.mjs) have them, for everyone alike. Each is its breed's dog, or the seal (petFigure),
 * gliding toward each position the server sends, its legs keeping pace at a walk, a trot or a
 * gallop, sitting, lying, napping under a 💤, sniffing, begging, rolling over and the rest.
 * It turns its head to whoever it's paying attention to, wags as happily as it feels and runs after
 * its ball. Its name floats over it, its feelings and lines in bubbles; a tap opens its card.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { findBreed } from '@/config/islandPets'
import { PET_BALL_FLIGHT, PET_FEELINGS } from './petWorld'
import { petInk, petParts } from './petFigure'
import { groundAt, heightAt } from './terrain'
import { outline, toon } from './toon'
import { AwayBadge, EmoteBadge, NameTag, SpeechStack } from './Walker'

// Further than this in one update is a jump (it turned up by its owner): snap instead of gliding
const SNAP = 12
const EMPTY = { target: null, flight: null }
// How high a thrown ball flies at the top of its arc, over the straight line between its ends
const BALL_ARC = 3.2
const BALL_RADIUS = 0.055

const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = THREE.MathUtils.damp

/** Where a pet's paws touch: a bridge's or deck's planks where there are some, else the ground. */
const groundHeight = (x, z) => groundAt(x, z) ?? heightAt(x, z)

/** A built part (modelPieces), drawn in the island's toon look with its ink outline. */
export function Model({ built, ink = '#5a3a1a', cast = true }) {
  return (
    <>
      <mesh geometry={built.body} material={toon('#ffffff', { vertexColors: true })} castShadow={cast} receiveShadow />
      {built.hull && <mesh geometry={built.hull} material={outline(ink)} />}
    </>
  )
}

/** A pet's ball: in the air after a throw, or lying where it landed until the pet picks it up. */
function Ball({ petRef, ball }) {
  const mesh = useRef(null)
  useFrame(() => {
    if (!mesh.current) return
    const { target, flight } = petRef.current
    const t = flight ? (performance.now() - flight.at) / 1000 / PET_BALL_FLIGHT : Infinity
    if (t < 1) {
      const [fx, fy, fz] = flight.from
      const [tx, tz] = flight.to
      const ground = groundHeight(tx, tz) + BALL_RADIUS
      mesh.current.position.set(fx + (tx - fx) * t, fy + (ground - fy) * t + BALL_ARC * 4 * t * (1 - t), fz + (tz - fz) * t)
      mesh.current.rotation.x += 0.4
      mesh.current.visible = true
      return
    }
    if (target?.ball && !target.c) {
      const [x, z] = target.ball
      mesh.current.position.set(x, groundHeight(x, z) + BALL_RADIUS, z)
      mesh.current.visible = true
      return
    }
    mesh.current.visible = false
  })
  return (
    <group ref={mesh} visible={false}>
      <Model built={ball} ink="#3a5a1a" cast={false} />
    </group>
  )
}

/**
 * Poses a dog for one frame. `act` is what the server says it's doing, `speed` how fast it's
 * really going (metres a second), `s` its running state (gait phase and how far into each pose);
 * `hipsY` and `neckY` are its breed's (petFigure's petDims).
 */
function poseDog(rig, { act, speed, joy, time, delta, s, lookYaw }) {
  const { hips, head, tail, legs, carry, hipsY, neckY, seal } = rig
  const ease = (key, on, rate = 6) => {
    s[key] = damp(s[key] ?? 0, on ? 1 : 0, rate, delta)
    return s[key]
  }
  const sit = ease('sit', act === 'sit' || act === 'listen' || act === 'bark')
  const beg = ease('beg', act === 'beg')
  const lie = ease('lie', act === 'lie' || act === 'sleep' || act === 'roll', 4)
  const sleep = ease('sleep', act === 'sleep', 2)
  const dig = ease('dig', act === 'dig')
  const nose = ease('nose', act === 'sniff' || act === 'eat' || act === 'dig')
  const roll = ease('roll', act === 'roll', 3)
  const tilt = ease('tilt', act === 'listen', 5)

  // The gait: steps quicken with speed; a gallop past a trot
  const moving = Math.min(1, speed / 1.2)
  const gallop = THREE.MathUtils.smoothstep(speed, 5.5, 8)
  s.phase = (s.phase ?? 0) + delta * (5 + speed * 1.6) * Math.min(1, speed * 2)
  const swing = (0.35 + 0.25 * gallop) * moving

  // The body: the hip pivot drops to sit, beg or lie, and tips up to sit and beg (- is nose up)
  const bounce = Math.abs(Math.sin(s.phase)) * 0.03 * moving * (1 + gallop * 2)
  // Sitting and lying drop the hips by as much as the legs are long (0.4 m legs drop 0.2 and 0.24)
  const legs01 = (hipsY - 0.04) / 0.4
  hips.position.y = hipsY - (0.2 * Math.max(sit, beg) + 0.24 * lie * (1 - Math.max(sit, beg))) * legs01 + bounce
  hips.rotation.x = -0.55 * sit - 1.05 * beg + 0.22 * dig + Math.sin(s.phase * 2) * 0.06 * gallop
  if (seal) {
    // A seal galumphs: its body humps up and down along its length as it hauls itself forward
    hips.rotation.x += Math.sin(s.phase) * 0.16 * moving
    hips.position.y += Math.max(0, Math.sin(s.phase)) * 0.05 * moving
  }
  // Rolling over onto its back and back again, legs waving
  hips.rotation.z = roll * Math.PI * 0.5 * (1 - Math.cos(time * 2.4))
  // Breathing, slower asleep
  hips.scale.setScalar(1 + Math.sin(time * (sleep > 0.5 ? 1.4 : 3)) * 0.012)
  // A spin: round and round on the spot, then settling on the nearest whole turn
  s.spin = act === 'spin' ? (s.spin ?? 0) + delta * 9 : damp(s.spin ?? 0, Math.round((s.spin ?? 0) / (Math.PI * 2)) * Math.PI * 2, 6, delta)

  // Legs: diagonal pairs at a walk and trot, front and back pairs together at a gallop
  legs.forEach(({ group, front, side }, i) => {
    const pair = front ? 0 : Math.PI
    const offset = gallop > 0.5 ? (front ? 0 : Math.PI * 0.6) + (side > 0 ? 0.25 : 0) : (side > 0 ? Math.PI : 0) + pair
    // A seal's front flippers push together, in time with its humps
    let angle = seal ? (Math.sin(s.phase) * 0.6 - 0.2) * moving : Math.sin(s.phase + offset) * swing
    // Sitting: front legs straight down (against the body's tip), hind legs folded forward
    angle += front ? 0.55 * sit : -1.0 * sit
    // Begging: front paws held up and forward, hind legs folded under
    angle += front ? 0.35 * beg : -0.5 * beg
    // Lying: front legs stretched ahead, hind legs tucked forward along the ground
    angle += (front ? -1.45 : -1.35) * lie * (1 - Math.max(sit, beg))
    // Digging: the front paws paddle fast in turn
    if (front) angle += dig * (Math.sin(time * 16 + i * Math.PI) * 0.6 - 0.35)
    group.rotation.x = angle
    // Rolled over, legs paddle in the air
    group.rotation.z = roll * Math.sin(time * 5 + i) * 0.3
  })

  // Head: down to sniff, eat or dig; resting on the paws asleep; up and barking; on one side to listen
  const bark = act === 'bark' ? Math.max(0, Math.sin(time * 11)) : 0
  head.rotation.x = 0.75 * nose + 0.35 * sleep * lie - 0.3 * bark + (act === 'eat' ? Math.sin(time * 9) * 0.12 : 0) + (act === 'sniff' ? Math.sin(time * 14) * 0.05 : 0) + 0.25 * beg - 0.15 * sit
  head.rotation.y = damp(head.rotation.y, lookYaw * (1 - sleep), 5, delta)
  head.rotation.z = 0.38 * tilt
  head.position.y = neckY - 0.12 * sleep * lie

  // Tail: up and wagging as happily as it feels; low and still asleep
  const wag = (0.25 + 0.6 * joy) * (1 - sleep)
  tail.rotation.y = Math.sin(time * (7 + joy * 9)) * wag + (act === 'spin' ? 0.6 : 0)
  tail.rotation.x = -0.35 * (1 - sleep) + 0.5 * sleep - 0.3 * (act === 'run' || gallop > 0.5 ? 1 : 0)

  carry.visible = Boolean(rig.carrying)
}

/**
 * A breed's dog, its parts on their rig: the body hanging from the hips, the head from the neck
 * (with the ball it carries), the tail and the four legs. `rig` is filled with the groups poseDog
 * moves (`hips`, `head`, `tail`, `carry`, `legs`); `onPick` makes it tappable through a bigger,
 * invisible target.
 */
export function PetBody({ breed, rig, onPick = null }) {
  const parts = petParts(breed)
  const { dims } = parts
  const ink = useMemo(() => petInk(breed), [breed])
  const keep = (key) => (group) => {
    rig.current[key] = group
  }
  return (
    <>
      <group ref={keep('hips')} position-y={dims.hipsY}>
        <Model built={parts.body} ink={ink} />
        <group ref={keep('head')} position={dims.neck}>
          <Model built={parts.head} ink={ink} />
          <group ref={keep('carry')} position={[0, -0.015, 0.06 + 0.15 * (breed.look.snout ?? 1)]} visible={false}>
            <Model built={parts.ball} ink="#3a5a1a" cast={false} />
          </group>
        </group>
        <group ref={keep('tail')} position={dims.tailRoot}>
          <Model built={parts.tail} ink={ink} />
        </group>
        {dims.legRoots.map((leg, i) => (
          <group
            key={i}
            ref={(group) => {
              rig.current.legs ??= []
              rig.current.legs[i] = group
            }}
            position={leg.at}
          >
            <Model built={parts.leg} ink={ink} />
          </group>
        ))}
      </group>
      {onPick && (
        <mesh position={[0, 0.45, 0.25]}>
          <boxGeometry args={[0.7, 1, 1.4]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}
    </>
  )
}

/** Poses a PetBody's rig for one frame, with the breed's own measurements. */
export function posePet(rig, dims, state) {
  const { hips, head, tail, carry, legs } = rig
  if (!hips || !head || !tail || !legs?.length) return
  poseDog({ hips, head, tail, carry, carrying: state.carrying, hipsY: dims.hipsY, neckY: dims.neck[1], seal: Boolean(dims.seal), legs: dims.legRoots.map((leg, i) => ({ ...leg, group: legs[i] })) }, state)
}

/** One pet: its breed's dog, posed each frame from what the server last said it's doing. */
function PetDog({ info, petsRef, peopleRef, me, show, mode, onPick }) {
  const { id } = info
  const entry = useMemo(() => ({ get current() { return petsRef.current.get(id) ?? EMPTY } }), [id, petsRef])
  const breed = findBreed(info.b)
  const root = useRef(null)
  const turn = useRef(null)
  const rig = useRef({})
  const zzz = useRef(null)
  const state = useRef({})
  const pose = useRef(null)
  const parts = breed ? petParts(breed) : null
  const dims = parts?.dims
  const size = breed?.look.size ?? 1

  useFrame(({ clock, scene }, delta) => {
    const target = entry.current.target
    if (!target || !root.current || !dims) return
    const step = Math.min(delta, 0.1)
    if (!pose.current) pose.current = { x: target.x, z: target.z, f: target.f }
    const p = pose.current
    const gap = Math.hypot(target.x - p.x, target.z - p.z)
    const k = gap > SNAP ? 1 : Math.min(1, step * 8)
    const before = { x: p.x, z: p.z }
    p.x += (target.x - p.x) * k
    p.z += (target.z - p.z) * k
    p.f += turnBetween(p.f, target.f) * Math.min(1, step * 9)
    const s = state.current
    const moved = gap > SNAP ? 0 : Math.hypot(p.x - before.x, p.z - before.z) / Math.max(step, 1e-3)
    s.speed = damp(s.speed ?? 0, moved, 8, step)
    root.current.position.set(p.x, groundHeight(p.x, p.z), p.z)
    root.current.rotation.y = p.f
    turn.current.rotation.y = s.spin ?? 0
    if (zzz.current) zzz.current.visible = target.a === 'sleep' && !show?.emote

    let lookYaw = 0
    if (target.l) {
      const them = target.l === me?.id ? scene.getObjectByName('visitor')?.position : peopleRef.current.get(target.l)?.target
      if (them) lookYaw = THREE.MathUtils.clamp(turnBetween(p.f, Math.atan2(them.x - p.x, them.z - p.z)), -0.9, 0.9)
    }
    // Its stride in its own metres: a little dog's legs go faster for the same speed
    posePet(rig.current, dims, { act: target.a, carrying: target.c, speed: s.speed / size, joy: target.j ?? 0.6, time: clock.elapsedTime, delta: step, s, lookYaw })
  })

  useEffect(() => {
    if (!onPick) return
    return () => {
      document.body.style.cursor = ''
    }
  }, [onPick])

  if (!breed || !parts) return null
  const handlers = onPick
    ? {
        onClick: (event) => {
          if (event.delta > 8) return
          event.stopPropagation()
          onPick(id)
        },
        onPointerOver: (event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        },
        onPointerOut: () => {
          document.body.style.cursor = ''
        },
      }
    : {}
  const feeling = show?.emote ? PET_FEELINGS[show.emote.e] : null
  const top = dims.top * size

  return (
    <>
      <Ball petRef={entry} ball={parts.ball} />
      <group ref={root} name={`pet:${id}`} {...handlers}>
        <group ref={turn} scale={size}>
          <PetBody breed={breed} rig={rig} onPick={onPick} />
        </group>
        {mode !== 'map' && <NameTag name={info.n} y={top + 0.35} />}
        <group ref={zzz} visible={false}>
          <AwayBadge x={-0.3} y={top + 0.15} />
        </group>
        {show?.says?.length > 0 && <SpeechStack lines={show.says} y={top + 0.5} variant="dog" />}
        {feeling && <EmoteBadge key={show.emote.at} emoji={feeling} at={show.emote.at} seconds={2.6} x={0.5} y={top - 0.05} />}
      </group>
    </>
  )
}

/**
 * @param {{ pets: Array<{ id: number, b: string, n: string }>, petsRef: { current: Map<number, { info: object, target: object|null, flight: object|null }> }, peopleRef: object, me: { id: string }|null, shows: Map, muted?: Set<string>, mode: string, onPick?: ((id: number) => void)|null }} props
 * `pets` are what the server says is on the island (useIslandPresence); a pet you muted shows no bubbles.
 */
export default function Pets({ pets, petsRef, peopleRef, me, shows, muted = new Set(), mode, onPick = null }) {
  return pets.map((info) => {
    const key = `pet:${info.id}`
    const show = shows.get(key)
    return <PetDog key={`${info.id}:${info.b}`} info={info} petsRef={petsRef} peopleRef={peopleRef} me={me} show={muted.has(key) ? (show?.emote ? { emote: show.emote } : undefined) : show} mode={mode} onPick={onPick} />
  })
}
