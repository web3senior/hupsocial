'use client'

/**
 * @file components/island/IslandDog.jsx
 * @description Coco on the island: his kennel, bowl and bed by the beach, and the dog himself
 * as his brain in the presence server (server/islandDog.mjs) has him, for everyone alike. He glides
 * toward each position the server sends (ten a second) with his legs keeping pace, a walk, a trot
 * or a gallop, and plays whatever he's doing: sitting, lying, napping under a 💤, sniffing, digging,
 * begging, eating, rolling over, spinning, barking or listening with his head on one side. He turns
 * his head to whoever he's paying attention to, wags as happily as he feels, carries his ball in
 * his mouth and runs after it when someone throws it. His feelings float up over him and his lines
 * show in a speech bubble; on the map a 🐕 pin shows where he is. A tap on him opens his card.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { BALL_FLIGHT, DOG_BED, DOG_BOWL, DOG_FEELINGS, DOG_HOME, DOG_NAME } from './dogWorld'
import { DOG_INK, HIPS, LEG_ROOTS, NECK, TAIL_ROOT, dogHome, dogParts, nameBoardTexture, santaHat } from './dogFigure'
import { useIslandTheme } from '@/hooks/useHupIsland'
import { heightAt } from './terrain'
import { outline, toon } from './toon'
import { AwayBadge, EmoteBadge, NameTag, SpeechStack } from './Walker'

// Further than this in one update is a jump: snap instead of gliding
const SNAP = 12
// How high the ball flies at the top of its arc, over the straight line between its ends
const BALL_ARC = 3.2
const BALL_RADIUS = 0.055

const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = THREE.MathUtils.damp

function Model({ built, ink = DOG_INK, cast = true }) {
  return (
    <>
      <mesh geometry={built.body} material={toon('#ffffff', { vertexColors: true })} castShadow={cast} receiveShadow />
      {built.hull && <mesh geometry={built.hull} material={outline(ink)} />}
    </>
  )
}

/** His kennel, its name board, the bowl and the bed, where dogWorld puts them. */
function DogHome() {
  const { kennel, bowl, bed } = dogHome()
  const board = useMemo(() => nameBoardTexture(DOG_NAME), [])
  useEffect(() => () => board.dispose(), [board])
  const at = (spot) => [spot.x, heightAt(spot.x, spot.z), spot.z]
  return (
    <>
      <group position={at(DOG_HOME)} rotation-y={DOG_HOME.facing}>
        <Model built={kennel} ink="#5a3a22" />
        <mesh position={[0, 0.98, 0.672]}>
          <planeGeometry args={[0.48, 0.13]} />
          <meshBasicMaterial map={board} toneMapped={false} />
        </mesh>
      </group>
      <group position={at(DOG_BOWL)}>
        <Model built={bowl} ink="#1f3f73" cast={false} />
      </group>
      <group position={at(DOG_BED)} rotation-y={DOG_HOME.facing}>
        <Model built={bed} ink="#1f3f73" cast={false} />
      </group>
    </>
  )
}

/** A pin over him on the map, big enough to find from high up. */
function MapPin({ follow }) {
  const sprite = useRef(null)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.beginPath()
    context.arc(64, 64, 58, 0, Math.PI * 2)
    context.fill()
    context.lineWidth = 6
    context.strokeStyle = '#d99a4e'
    context.stroke()
    context.font = '72px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('🐕', 64, 70)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [])
  useEffect(() => () => texture.dispose(), [texture])
  useFrame(({ camera }) => {
    const root = follow.current
    if (!sprite.current || !root) return
    // The same size on screen however far out the map is zoomed
    const size = Math.max(3, camera.position.distanceTo(root.position) * 0.035)
    sprite.current.position.set(root.position.x, root.position.y + 1.2 + size / 2, root.position.z)
    sprite.current.scale.set(size, size, 1)
  })
  return (
    <sprite ref={sprite} renderOrder={13}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  )
}

/** His ball: in the air after a throw, or lying where it landed until he picks it up. */
function Ball({ dogRef }) {
  const mesh = useRef(null)
  const { ball } = dogParts()
  useFrame(() => {
    if (!mesh.current) return
    const { target, flight } = dogRef.current
    const t = flight ? (performance.now() - flight.at) / 1000 / BALL_FLIGHT : Infinity
    if (t < 1) {
      const [fx, fy, fz] = flight.from
      const [tx, tz] = flight.to
      const ground = heightAt(tx, tz) + BALL_RADIUS
      mesh.current.position.set(fx + (tx - fx) * t, fy + (ground - fy) * t + BALL_ARC * 4 * t * (1 - t), fz + (tz - fz) * t)
      mesh.current.rotation.x += 0.4
      mesh.current.visible = true
      return
    }
    if (target?.ball && !target.c) {
      const [x, z] = target.ball
      mesh.current.position.set(x, heightAt(x, z) + BALL_RADIUS, z)
      mesh.current.visible = true
      return
    }
    mesh.current.visible = false
  })
  return (
    <group ref={mesh} visible={false}>
      <Model built={ball} cast={false} />
    </group>
  )
}

/**
 * Poses him for one frame. `act` is what the server says he's doing, `speed` how fast he's
 * really going (metres a second), `s` his running state (gait phase and how far into each pose).
 */
function poseDog(rig, { act, speed, joy, time, delta, s, lookYaw }) {
  const { hips, head, tail, legs, carry } = rig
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
  hips.position.y = HIPS.y - 0.2 * Math.max(sit, beg) - 0.24 * lie * (1 - Math.max(sit, beg)) + bounce
  hips.rotation.x = -0.55 * sit - 1.05 * beg + 0.22 * dig + Math.sin(s.phase * 2) * 0.06 * gallop
  // Rolling over onto his back and back again, legs waving
  hips.rotation.z = roll * Math.PI * 0.5 * (1 - Math.cos(time * 2.4))
  // Breathing, slower asleep
  hips.scale.setScalar(1 + Math.sin(time * (sleep > 0.5 ? 1.4 : 3)) * 0.012)
  // A spin: round and round on the spot, then settling on the nearest whole turn
  s.spin = act === 'spin' ? (s.spin ?? 0) + delta * 9 : damp(s.spin ?? 0, Math.round((s.spin ?? 0) / (Math.PI * 2)) * Math.PI * 2, 6, delta)

  // Legs: diagonal pairs at a walk and trot, front and back pairs together at a gallop
  legs.forEach(({ group, front, side }, i) => {
    const pair = front ? 0 : Math.PI
    const offset = gallop > 0.5 ? (front ? 0 : Math.PI * 0.6) + (side > 0 ? 0.25 : 0) : (side > 0 ? Math.PI : 0) + pair
    let angle = Math.sin(s.phase + offset) * swing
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
  head.position.y = NECK[1] - 0.12 * sleep * lie

  // Tail: up and wagging as happily as he feels; low and still asleep
  const wag = (0.25 + 0.6 * joy) * (1 - sleep)
  tail.rotation.y = Math.sin(time * (7 + joy * 9)) * wag + (act === 'spin' ? 0.6 : 0)
  tail.rotation.x = -0.35 * (1 - sleep) + 0.5 * sleep - 0.3 * (act === 'run' || gallop > 0.5 ? 1 : 0)

  carry.visible = Boolean(rig.carrying)
}

/**
 * @param {{ dogRef: object, peopleRef: object, me: { id: string }|null, show: { emote?: { e: string, at: number }, says?: Array<{ text: string, at: number }> }|undefined, mode: string, onPick: (() => void)|null }} props
 */
export default function IslandDog({ dogRef, peopleRef, me, show, mode, onPick }) {
  const root = useRef(null)
  const turn = useRef(null)
  const hips = useRef(null)
  const head = useRef(null)
  const tail = useRef(null)
  const carry = useRef(null)
  const legRefs = useRef([])
  const zzz = useRef(null)
  const state = useRef({})
  const pose = useRef(null)
  const parts = dogParts()
  // A season can dress him (config/islandThemes.js's santaHat)
  const theme = useIslandTheme()
  const hat = Boolean(theme?.config?.pieces?.includes('santaHat'))

  useFrame(({ clock, scene }, delta) => {
    const target = dogRef.current.target
    if (!target || !root.current || !hips.current) return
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
    root.current.position.set(p.x, heightAt(p.x, p.z), p.z)
    root.current.rotation.y = p.f
    turn.current.rotation.y = s.spin ?? 0
    if (zzz.current) zzz.current.visible = target.a === 'sleep' && !show?.emote

    // Who he's paying attention to: his head turns their way, as far as a neck goes
    let lookYaw = 0
    if (target.l) {
      const them = target.l === me?.id ? scene.getObjectByName('visitor')?.position : peopleRef.current.get(target.l)?.target
      if (them) lookYaw = THREE.MathUtils.clamp(turnBetween(p.f, Math.atan2(them.x - p.x, them.z - p.z)), -0.9, 0.9)
    }
    poseDog(
      { hips: hips.current, head: head.current, tail: tail.current, carry: carry.current, carrying: target.c, legs: LEG_ROOTS.map((leg, i) => ({ ...leg, group: legRefs.current[i] })) },
      { act: target.a, speed: s.speed, joy: target.j ?? 0.6, time: clock.elapsedTime, delta: step, s, lookYaw },
    )
  })

  // Leaving while hovered mustn't leave the page with a pointer cursor
  useEffect(() => {
    if (!onPick) return
    return () => {
      document.body.style.cursor = ''
    }
  }, [onPick])
  const handlers = onPick
    ? {
        onClick: (event) => {
          if (event.delta > 8) return
          event.stopPropagation()
          onPick()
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
  const feeling = show?.emote ? DOG_FEELINGS[show.emote.e] : null

  return (
    <>
      <DogHome />
      <Ball dogRef={dogRef} />
      <group ref={root} name="dog" {...handlers}>
        <group ref={turn}>
          <group ref={hips} position-y={HIPS.y}>
            <Model built={parts.body} />
            <group ref={head} position={NECK}>
              <Model built={parts.head} />
              {hat && <Model built={santaHat()} />}
              <group ref={carry} position={[0, -0.015, 0.2]} visible={false}>
                <Model built={parts.ball} cast={false} />
              </group>
            </group>
            <group ref={tail} position={TAIL_ROOT}>
              <Model built={parts.tail} />
            </group>
            {LEG_ROOTS.map((leg, i) => (
              <group
                key={i}
                ref={(group) => {
                  legRefs.current[i] = group
                }}
                position={leg.at}
              >
                <Model built={parts.leg} />
              </group>
            ))}
          </group>
          {/* A bigger, invisible target, so he's easy to tap */}
          {onPick && (
            <mesh position={[0, 0.45, 0.25]}>
              <boxGeometry args={[0.6, 0.9, 1.3]} />
              <meshBasicMaterial visible={false} />
            </mesh>
          )}
        </group>
        {mode !== 'map' && <NameTag name={DOG_NAME} y={1.15} />}
        {/* 💤 while he naps (shown or hidden each frame: what he's doing changes without a render) */}
        <group ref={zzz} visible={false}>
          <AwayBadge x={-0.3} y={0.95} />
        </group>
        {show?.says?.length > 0 && <SpeechStack lines={show.says} y={1.3} variant="dog" />}
        {feeling && <EmoteBadge key={show.emote.at} emoji={feeling} at={show.emote.at} seconds={2.6} x={0.55} y={0.7} />}
      </group>
      {mode === 'map' && <MapPin follow={root} />}
    </>
  )
}
