'use client'

/**
 * @file components/island/Seals.jsx
 * @description Three seals off the arrival beach. Two lie hauled out on a low rock in the shallows
 * (terrain's SEAL_ROCK, which walkers go round): they breathe slowly, lift their heads now and then
 * to look about, and every so often one barks, nodding as it calls, its tail flippers waving. The
 * third swims slow loops round the rock with its head above the water, diving now and then and
 * coming back up in a spreading ripple. Scenery: every visitor sees the same seals, and none of it
 * is shared.
 */

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SEAL_ROCK } from './terrain'
import { outline, toon } from './toon'

// --- Shapes and colours ---

const ball = new THREE.SphereGeometry(1, 14, 10)
const rockShape = new THREE.DodecahedronGeometry(1, 0)
const ring = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2)
const smile = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(-0.045, -0.035, 0), new THREE.Vector3(0, -0.052, 0.008), new THREE.Vector3(0.045, -0.035, 0),
]), 6, 0.006, 4, false)
const whiskers = [-1, 1].map((side) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(side * 0.075, -0.018, 0.26), new THREE.Vector3(side * 0.16, -0.005, 0.29), new THREE.Vector3(side * 0.22, 0.018, 0.33),
]), 7, 0.004, 4, false))
const flipperGroove = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0, -0.07), new THREE.Vector3(0, 0.01, 0), new THREE.Vector3(0, 0, 0.07),
]), 6, 0.0035, 4, false)

const COATS = [
  { coat: '#7c7f88', belly: '#b7b4ad' },
  { coat: '#8b8174', belly: '#c9bfae' },
  { coat: '#6f747e', belly: '#aeb0ac' },
]
const EYE = '#1d1a1f'
const NOSE = '#2b2427'
const WHISKERS = '#514b4c'
const EYE_GLINT = '#fff4dc'
const RIPPLE = '#ffffff'
// Weathered grey stone, darker than the beach rocks so the seals stand out on it
const STONE = '#8f8a86'

// The rock rises from the sand to this height above the water; the basking seals lie on it
const ROCK_TOP = 0.42
// The swimmer's loop round the rock: its middle (seaward of the rock, where the water stays over
// 0.8 m deep all the way round), radii, and pace (radians a second)
const LOOP = { x: 0, z: 2, rx: 4.5, rz: 2.8, speed: 0.22 }
// How often the swimmer dives (seconds), and how long it stays under
const DIVE_EVERY = 15
const DIVE_FOR = 4

const smooth = (from, to, value) => THREE.MathUtils.smoothstep(value, from, to)

/** A toon shape with its ink outline. */
function Part({ geometry = ball, color, position, scale, rotation, line = true }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color, { snow: geometry === rockShape })} castShadow receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * One seal, nose toward +z, lying on its belly at y = 0. Its head, tail and body are handed back
 * through `parts` so the caller can move them.
 */
function Seal({ coat, belly, parts }) {
  const set = (name) => (node) => {
    parts.current[name] = node
  }
  return (
    <group ref={set('body')}>
      <Part color={coat} position={[0, 0.2, 0]} scale={[0.27, 0.22, 0.58]} />
      <Part color={belly} position={[0, 0.13, 0.04]} scale={[0.24, 0.13, 0.52]} line={false} />
      {/* A few soft mottles break up the smooth back without changing the rounded silhouette */}
      {[-1, 1].flatMap((side) => [-0.28, 0.02, 0.3].map((along, index) => (
        <Part
          key={`spot-${side}-${along}`}
          color={belly}
          position={[side * (0.13 + (index % 2) * 0.025), 0.365, along]}
          scale={[0.035, 0.009, 0.055]}
          line={false}
        />
      )))}
      {/* Small darker flecks along the shoulders give the coat a natural mottled pattern */}
      {[-1, 1].flatMap((side) => [-0.22, -0.02, 0.17].map((along, index) => (
        <Part
          key={`coat-${side}-${along}`}
          color={coat}
          position={[side * 0.235, 0.245 + (index % 2) * 0.035, along]}
          scale={[0.012, 0.018, 0.035]}
          line={false}
        />
      )))}
      {/* Front flippers, splayed a little */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <Part color={coat} position={[side * 0.24, 0.07, 0.26]} rotation={[0, side * 0.6, side * -0.3]} scale={[0.05, 0.025, 0.15]} />
          <Part color={belly} position={[side * 0.245, 0.092, 0.27]} rotation={[0, side * 0.6, side * -0.3]} scale={[0.026, 0.006, 0.09]} line={false} />
          {[0, 1].map((groove) => (
            <mesh key={groove} geometry={flipperGroove} material={toon('#d0c9bd')} position={[side * (0.25 + groove * 0.012), 0.099, 0.25 + groove * 0.035]} rotation-y={side * 0.6} />
          ))}
        </group>
      ))}
      {/* The head turns at the neck */}
      <group ref={set('head')} position={[0, 0.3, 0.46]}>
        <Part color={coat} position={[0, 0.04, 0.08]} scale={[0.19, 0.17, 0.2]} />
        <Part color={belly} position={[0, -0.01, 0.24]} scale={[0.09, 0.075, 0.09]} line={false} />
        <mesh geometry={ball} material={toon(NOSE)} position={[0, 0.02, 0.32]} scale={[0.03, 0.022, 0.02]} />
        {[-1, 1].map((side) => <mesh key={side} geometry={ball} material={toon(NOSE)} position={[side * 0.018, 0.034, 0.337]} scale={[0.006, 0.004, 0.004]} />)}
        <mesh geometry={smile} material={toon(NOSE)} position={[0, -0.025, 0.322]} />
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh geometry={ball} material={toon(EYE)} position={[side * 0.085, 0.09, 0.2]} scale={0.035} />
            <mesh geometry={ball} material={toon(EYE_GLINT)} position={[side * 0.093, 0.103, 0.226]} scale={0.009} />
            {[0, 1, 2].map((dot) => (
              <mesh key={dot} geometry={ball} material={toon(WHISKERS)} position={[side * (0.09 + dot * 0.012), 0.005 - dot * 0.012, 0.267 + dot * 0.018]} scale={0.006} />
            ))}
            <mesh geometry={whiskers[side === -1 ? 0 : 1]} material={toon('#d1c9ba')} />
          </group>
        ))}
      </group>
      {/* Tail flippers in a V, lifting and waving from the hips */}
      <group ref={set('tail')} position={[0, 0.17, -0.56]}>
        {[-1, 1].map((side) => (
          <group key={side}>
            <Part color={coat} position={[side * 0.07, 0, -0.12]} rotation={[0, side * 0.45, 0]} scale={[0.07, 0.022, 0.16]} />
            <Part color={belly} position={[side * 0.08, 0.009, -0.22]} scale={[0.035, 0.008, 0.035]} line={false} />
          </group>
        ))}
      </group>
    </group>
  )
}

/** A seal lying on the rock: breathing, looking about, and now and then barking. */
function BaskingSeal({ look, position, turn, phase }) {
  const parts = useRef({})
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase
    const { body, head, tail } = parts.current
    if (!body || !head || !tail) return
    body.scale.y = 1 + Math.sin(t * 1.1) * 0.035
    // Every 11 s it lifts its head for a few seconds and looks about; every other time it barks
    const cycle = t % 11
    const lift = smooth(0, 0.8, cycle) * (1 - smooth(4.2, 5.2, cycle))
    const barking = Math.floor(t / 11) % 2 === 0 && cycle > 1.2 && cycle < 2.6
    const nod = barking ? Math.abs(Math.sin(t * 11)) * 0.18 : 0
    head.rotation.x = -0.55 * lift + nod
    head.rotation.y = Math.sin(t * 0.7) * 0.55 * lift
    // The banana pose: tail flippers up, waving lazily (harder while barking)
    tail.rotation.x = -0.35 - Math.sin(t * (barking ? 6 : 1.6)) * (barking ? 0.25 : 0.12)
  })
  return (
    <group position={position} rotation-y={turn}>
      <Seal {...look} parts={parts} />
    </group>
  )
}

/** The seal swimming loops round the rock, head up, diving now and then. */
function SwimmingSeal({ look }) {
  const seal = useRef(null)
  const parts = useRef({})
  const ripple = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const group = seal.current
    if (!group) return
    const a = t * LOOP.speed
    const x = SEAL_ROCK.x + LOOP.x + Math.cos(a) * LOOP.rx
    const z = SEAL_ROCK.z + LOOP.z + Math.sin(a) * LOOP.rz
    // Along the loop: its tangent, as a heading
    const heading = Math.atan2(-Math.sin(a) * LOOP.rx, Math.cos(a) * LOOP.rz)
    // Under for DIVE_FOR seconds of every DIVE_EVERY, easing down and back up
    const u = t % DIVE_EVERY
    const under = smooth(0, 0.9, u) * (1 - smooth(DIVE_FOR - 0.9, DIVE_FOR, u))
    const bob = Math.sin(t * 2.1) * 0.025
    group.position.set(x, -0.27 - under * 0.2 + bob * (1 - under), z)
    // Nose down going under, up coming back
    const change = smooth(0, 0.9, u + 0.3) * (1 - smooth(DIVE_FOR - 0.9, DIVE_FOR, u + 0.3)) - under
    group.rotation.set(Math.max(-0.4, Math.min(0.4, change * 3)), heading, Math.sin(t * 1.3) * 0.08, 'YXZ')
    const { head, tail } = parts.current
    // Head held up above the water while it swims at the surface
    if (head) head.rotation.x = -0.45 * (1 - under)
    if (tail) tail.rotation.x = Math.sin(t * 3.2) * 0.35
    // A ripple spreads where it comes back up, and gently round it at the surface
    const r = ripple.current
    if (r) {
      const grow = (t * 0.6) % 1
      r.position.set(x, 0.03, z)
      r.scale.setScalar(0.5 + grow * 0.9)
      r.material.opacity = (1 - under) * (1 - grow) * 0.45
      r.visible = r.material.opacity > 0.01
    }
  })
  return (
    <>
      <group ref={seal}>
        <Seal {...look} parts={parts} />
      </group>
      <mesh ref={ripple} geometry={ring} visible={false}>
        <meshBasicMaterial color={RIPPLE} transparent opacity={0} depthWrite={false} />
      </mesh>
    </>
  )
}

export default function Seals() {
  return (
    <group>
      {/* The rock: from the sand up to a little above the water, flat enough on top to lie on */}
      <group position={[SEAL_ROCK.x, 0, SEAL_ROCK.z]}>
        <Part geometry={rockShape} color={STONE} position={[0, ROCK_TOP - 0.78, 0]} rotation={[0, 0.4, 0]} scale={[1.55, 0.78, 1.15]} />
        <Part geometry={rockShape} color={STONE} position={[1.15, -0.45, 0.7]} rotation={[0.3, 1.2, 0]} scale={[0.55, 0.6, 0.5]} />
        <BaskingSeal look={COATS[0]} position={[-0.62, ROCK_TOP - 0.14, 0.28]} turn={2.6} phase={0} />
        <BaskingSeal look={COATS[1]} position={[0.62, ROCK_TOP - 0.14, -0.3]} turn={-0.2} phase={5.5} />
      </group>
      <SwimmingSeal look={COATS[2]} />
    </group>
  )
}
