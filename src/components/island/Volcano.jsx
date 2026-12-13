'use client'

/**
 * @file components/island/Volcano.jsx
 * @description What makes the hill in the island's middle a volcano: a pool of glowing lava in the
 * crater, its crust drifting and bubbles popping, embers and smoke rising from the rim; the cave in
 * its west slope (terrain CAVE), its mouth framed in boulders and closed with a round golden cover
 * glowing warm, a torch either side and crates and a treasure chest piled by it; and the trails up
 * the mountain (terrain PATHS): golden sparkles drifting along them, and signposts where they start
 * and fork. The cover is sealed: nothing opens it yet. Scenery: every visitor sees the same mountain.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CAVE, FALLS, PATHS, VOLCANO, heightAt } from './terrain'
import { GlowSpot, Halo } from './GlowLights'
import { outline, toon } from './toon'

// --- Shapes and colours ---

const ball = new THREE.SphereGeometry(1, 12, 9)
const rock = new THREE.DodecahedronGeometry(1, 0)
const disc = new THREE.CylinderGeometry(1, 1, 1, 28)
const lavaPool = new THREE.CircleGeometry(3.2, 32).rotateX(-Math.PI / 2)
const torchPole = new THREE.CylinderGeometry(0.06, 0.08, 1.5, 6)
const flame = new THREE.ConeGeometry(0.13, 0.36, 7)
const box = new THREE.BoxGeometry(1, 1, 1)
const lid = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2)
const post = new THREE.CylinderGeometry(0.07, 0.08, 1, 6)
const board = new THREE.BoxGeometry(1, 0.32, 0.06)
const boardFace = new THREE.PlaneGeometry(1.0, 0.3)

const LAVA = '#ff6a1a'
const LAVA_HOT = '#ffd23f'
const CRUST = '#4a2a20'
const SMOKE = '#d9d2cc'
const CAVE_ROCK = '#7d6e66'
const CAVE_DARK = '#1d1512'
const GOLD = '#f5c542'
const GOLD_DEEP = '#c9932a'

/** A toon shape with its ink outline. */
function Part({ geometry = ball, color, position, scale, rotation, line = true, emissive = null }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color, emissive ? { emissive } : {})} />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

// --- The crater ---

// Lava glows by itself: unlit, and kept out of tone mapping so it stays bright at night
const lavaMaterial = new THREE.MeshBasicMaterial({ color: LAVA, toneMapped: false })
const bubbleMaterial = new THREE.MeshBasicMaterial({ color: LAVA_HOT, toneMapped: false })

/** The lava pool: crust drifting round, bubbles swelling and popping, its glow breathing. */
function Lava({ floor, rim }) {
  const crust = useRef(null)
  const bubbles = useRef([])
  const crusts = useMemo(
    () => Array.from({ length: 9 }, (_, i) => ({ angle: i * 0.7 + (i % 3) * 0.4, reach: 0.7 + (i % 4) * 0.55, size: 0.28 + (i % 3) * 0.14 })),
    [],
  )
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (crust.current) crust.current.rotation.y = t * 0.04
    lavaMaterial.color.set(LAVA).lerp(bubbleMaterial.color, 0.12 + 0.1 * Math.sin(t * 0.9))
    bubbles.current.forEach((bubble, i) => {
      if (!bubble) return
      // Each bubble swells over a couple of seconds, then pops and starts again somewhere else
      const life = (t * 0.45 + i * 0.37) % 1
      const round = Math.floor(t * 0.45 + i * 0.37)
      const angle = round * 2.4 + i * 1.7
      const reach = 0.4 + ((round + i) % 5) * 0.45
      bubble.position.set(Math.cos(angle) * reach, 0.02, Math.sin(angle) * reach)
      bubble.scale.setScalar(life < 0.9 ? 0.05 + life * 0.22 : 0.001)
    })
  })
  return (
    <group position={[VOLCANO.x, floor + 0.15, VOLCANO.z]}>
      <mesh geometry={lavaPool} material={lavaMaterial} />
      <group ref={crust}>
        {crusts.map(({ angle, reach, size }, i) => (
          <mesh key={i} geometry={ball} material={toon(CRUST)} position={[Math.cos(angle) * reach, 0.01, Math.sin(angle) * reach]} scale={[size, 0.03, size * 0.7]} rotation-y={angle} />
        ))}
      </group>
      {Array.from({ length: 5 }, (_, i) => (
        <mesh key={i} ref={(node) => { bubbles.current[i] = node }} geometry={ball} material={bubbleMaterial} scale={0.001} />
      ))}
      {/* Just under the rim, so the glow shows over it from the slopes and the beach below */}
      <Halo position={[0, (rim - floor) * 0.85, 0]} color="#ff8a3a" size={20} pulse />
    </group>
  )
}

/** Smoke curling up out of the crater, each puff swelling and thinning as it rises. */
function Smoke({ rim }) {
  const puffs = useRef([])
  const materials = useMemo(() => Array.from({ length: 8 }, () => new THREE.MeshToonMaterial({ color: SMOKE, transparent: true, depthWrite: false })), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    puffs.current.forEach((puff, i) => {
      if (!puff) return
      const life = (t * 0.06 + i / puffs.current.length) % 1
      // Drifting off with the wind as it climbs
      puff.position.set(Math.sin(i * 2.1) * 0.8 + life * 4, rim - 2 + life * 14, Math.cos(i * 1.3) * 0.8 + life * 1.5)
      puff.scale.setScalar(1.2 + life * 3.2)
      materials[i].opacity = Math.sin(life * Math.PI) * 0.4
    })
  })
  return (
    <group position={[VOLCANO.x, 0, VOLCANO.z]}>
      {materials.map((material, i) => (
        <mesh key={i} ref={(node) => { puffs.current[i] = node }} geometry={ball} material={material} />
      ))}
    </group>
  )
}

// --- The cave ---

// Boulders framing the mouth, in the cave's own frame (+z out of the mountain): [x, y, z, size]
const ARCH = [
  [-1.9, 0.5, 0, 0.95], [1.9, 0.5, 0, 0.95], [-2.05, 1.5, -0.15, 0.85], [2.05, 1.5, -0.15, 0.85],
  [-1.6, 2.45, -0.25, 0.8], [1.6, 2.45, -0.25, 0.8], [-0.6, 3.05, -0.3, 0.8], [0.6, 3.05, -0.3, 0.8],
  [0, 3.35, -0.7, 0.9], [-2.9, 0.4, -0.6, 1.1], [2.9, 0.45, -0.6, 1.05], [-2.4, 2.6, -1.2, 1.1],
  [2.4, 2.7, -1.2, 1.1], [0, 3.9, -1.6, 1.3],
]

/** A point in the cave's frame, in the world. */
const caveWorld = (x, z) => ({
  x: CAVE.x + x * Math.cos(CAVE.facing) + z * Math.sin(CAVE.facing),
  z: CAVE.z - x * Math.sin(CAVE.facing) + z * Math.cos(CAVE.facing),
})

// The glow seeping round the cover: unlit and out of tone mapping, so it stays warm at night
const caveGlowMaterial = new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false })

/** A wooden crate with darker slats across its faces. */
function Crate({ position, size, turn }) {
  return (
    <group position={position} rotation-y={turn} scale={size}>
      <Part geometry={box} color="#b9844b" />
      {[-0.42, 0.42].map((y) => (
        <Part key={y} geometry={box} color="#8a5a33" position={[0, y, 0]} scale={[1.04, 0.12, 1.04]} line={false} />
      ))}
    </group>
  )
}

/** A treasure chest, its lid open on a heap of gold. */
function Chest({ position, turn }) {
  return (
    <group position={position} rotation-y={turn}>
      <Part geometry={box} color="#8a5a33" position={[0, 0.3, 0]} scale={[0.9, 0.55, 0.6]} />
      <Part geometry={box} color={GOLD_DEEP} position={[0, 0.3, 0.31]} scale={[0.92, 0.08, 0.03]} line={false} />
      <Part geometry={lid} color="#8a5a33" position={[0, 0.68, -0.32]} rotation={[-1.2, 0, 0]} scale={[0.9, 0.9, 0.6]} />
      <Part geometry={ball} color={GOLD} position={[0, 0.6, 0]} scale={[0.4, 0.14, 0.25]} emissive="#7a5208" />
      <mesh geometry={ball} material={toon('#ff5c8a')} position={[-0.15, 0.73, 0.02]} scale={0.06} />
      <mesh geometry={ball} material={toon('#62d2f2')} position={[0.18, 0.71, -0.05]} scale={0.05} />
    </group>
  )
}

/** The sealed cave: a dark mouth in a ring of boulders, closed with a round golden cover. */
function Cave() {
  const ground = useMemo(() => heightAt(CAVE.x, CAVE.z), [])
  // Each boulder sits on the slope where it is, so the arch beds into the mountain
  const arch = useMemo(
    () =>
      ARCH.map(([x, y, z, size], i) => {
        const at = caveWorld(x, z)
        return { x, y: y + Math.max(0, heightAt(at.x, at.z) - ground) * 0.6, z, size, turn: i * 1.3 }
      }),
    [ground],
  )
  const shine = useRef(null)
  useFrame(({ clock }) => {
    // A glint sweeping slowly across the cover
    if (shine.current) shine.current.position.x = Math.sin(clock.elapsedTime * 0.5) * 0.9
  })
  return (
    <group position={[CAVE.x, ground, CAVE.z]} rotation-y={CAVE.facing}>
      {/* The dark of the cave, just behind the cover */}
      <mesh geometry={disc} material={toon(CAVE_DARK)} position={[0, 1.45, -0.35]} rotation-x={Math.PI / 2} scale={[1.55, 0.2, 1.6]} />
      {arch.map(({ x, y, z, size, turn }, i) => (
        <Part key={i} geometry={rock} color={CAVE_ROCK} position={[x, y, z]} rotation={[turn * 0.3, turn, 0]} scale={size} />
      ))}
      {/* The golden cover: a round door with a raised rim, spokes, rivets and a locked plate */}
      <group position={[0, 1.45, 0.05]} rotation-x={Math.PI / 2}>
        <Part geometry={disc} color={GOLD} scale={[1.35, 0.14, 1.35]} emissive="#b07a12" />
        <Part geometry={disc} color={GOLD_DEEP} position={[0, 0.08, 0]} scale={[1.12, 0.04, 1.12]} line={false} />
        {Array.from({ length: 8 }, (_, i) => {
          const angle = (i / 8) * Math.PI * 2
          return (
            <group key={i}>
              <Part geometry={ball} color={GOLD} position={[Math.cos(angle) * 0.55, 0.1, Math.sin(angle) * 0.55]} rotation={[0, -angle, 0]} scale={[0.55, 0.035, 0.06]} line={false} />
              <Part geometry={ball} color={GOLD_DEEP} position={[Math.cos(angle + 0.39) * 1.22, 0.09, Math.sin(angle + 0.39) * 1.22]} scale={0.07} line={false} />
            </group>
          )
        })}
        {/* The lock: a plate, a keyhole, and a padlock hanging from it */}
        <Part geometry={disc} color={GOLD_DEEP} position={[0, 0.13, 0]} scale={[0.32, 0.06, 0.32]} />
        <mesh geometry={disc} material={toon(CAVE_DARK)} position={[0, 0.17, 0.03]} scale={[0.07, 0.02, 0.07]} />
        <mesh geometry={ball} material={toon(CAVE_DARK)} position={[0, 0.17, 0.1]} scale={[0.035, 0.02, 0.08]} />
        <mesh ref={shine} geometry={ball} material={toon('#fff6c8', { emissive: '#fff0a0' })} position={[0, 0.16, -0.4]} scale={[0.06, 0.01, 0.5]} />
      </group>
      {/* Warm light seeping round the cover's edge, and its glow on the air in front */}
      <mesh geometry={disc} material={caveGlowMaterial} position={[0, 1.45, -0.2]} rotation-x={Math.PI / 2} scale={[1.5, 0.05, 1.5]} />
      <Halo position={[0, 1.45, 0.4]} color={GOLD} size={4.4} pulse />
      {/* Crates and a treasure chest piled by the mouth */}
      <Crate position={[-3.3, 0.3, 1.7]} size={0.6} turn={0.3} />
      <Crate position={[-3.0, 0.82, 1.6]} size={0.45} turn={-0.4} />
      <Crate position={[-3.9, 0.25, 0.9]} size={0.5} turn={0.9} />
      <Chest position={[3.4, 0, 1.9]} turn={-0.5} />
      {/* A flat stone step before it */}
      <Part geometry={disc} color="#9a8b80" position={[0, 0.02, 1.2]} scale={[1.6, 0.12, 0.9]} />
      {/* A torch either side */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 2.5, 0, 1.1]}>
          <Part geometry={torchPole} color="#6b4a2e" position={[0, 0.75, 0]} />
          <Part geometry={flame} color="#ffb347" position={[0, 1.65, 0]} emissive="#ff8a3a" line={false} />
          <GlowSpot position={[0, 1.7, 0]} color="#ffb060" intensity={2.5} distance={5} halo={1.2} />
        </group>
      ))}
    </group>
  )
}

// --- Embers ---

const EMBERS = 28
const emberMaterial = new THREE.MeshBasicMaterial({ color: LAVA_HOT, toneMapped: false })

/** Sparks rising out of the crater on the hot air, drifting off with the wind and dying out. */
function Embers({ floor, rim }) {
  const mesh = useRef(null)
  const seeds = useMemo(() => Array.from({ length: EMBERS }, (_, i) => ({ phase: i / EMBERS, angle: i * 2.39, spin: 0.6 + (i % 5) * 0.25 })), [])
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ clock }) => {
    if (!mesh.current) return
    const t = clock.elapsedTime
    seeds.forEach((seed, i) => {
      const life = (t * 0.11 + seed.phase) % 1
      const swirl = seed.angle + t * seed.spin * 0.3
      const x = VOLCANO.x + Math.cos(swirl) * (0.6 + life * 2.2) + life * 5
      const z = VOLCANO.z + Math.sin(swirl) * (0.6 + life * 2.2) + life * 2
      const y = floor + 0.4 + life * (rim - floor + 9)
      const size = 0.09 * Math.sin(life * Math.PI) + 0.001
      matrix.makeScale(size, size, size).setPosition(x, y, z)
      mesh.current.setMatrixAt(i, matrix)
    })
    mesh.current.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[ball, emberMaterial, EMBERS]} frustumCulled={false} />
}

// --- The golden trail ---

// Each path's points with the ground's height under them, worked out once
const TRAILS = PATHS.map((line) => line.map((point) => ({ x: point.x, y: heightAt(point.x, point.z), z: point.z })))
const SPARKS_PER_METRE = 0.55

let sparkTexture = null
const sparkMap = () => {
  if (sparkTexture) return sparkTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  const fade = context.createRadialGradient(16, 16, 0, 16, 16, 16)
  fade.addColorStop(0, 'rgba(255,255,255,1)')
  fade.addColorStop(0.3, 'rgba(255,240,180,0.8)')
  fade.addColorStop(1, 'rgba(255,220,120,0)')
  context.fillStyle = fade
  context.fillRect(0, 0, 32, 32)
  sparkTexture = new THREE.CanvasTexture(canvas)
  return sparkTexture
}

/** Golden sparkles drifting slowly up the paths, bobbing over the ground and twinkling. */
function GoldenTrail() {
  const sparks = useMemo(() => {
    const list = []
    TRAILS.forEach((trail, line) => {
      const count = Math.round(trail.length * 0.8 * SPARKS_PER_METRE)
      for (let k = 0; k < count; k++) list.push({ line, start: k / count, side: ((k * 7) % 11) / 11 - 0.5, phase: k * 1.7 })
    })
    return list
  }, [])
  const geometry = useMemo(() => {
    const made = new THREE.BufferGeometry()
    made.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(sparks.length * 3), 3))
    return made
  }, [sparks])
  const material = useMemo(
    () => new THREE.PointsMaterial({ map: sparkMap(), color: '#ffd76a', size: 0.42, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    [],
  )
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const positions = geometry.attributes.position
    sparks.forEach((spark, i) => {
      const trail = TRAILS[spark.line]
      // Each one creeps up its path, about a metre every ten seconds, and starts again at the bottom
      const along = ((spark.start + t * 0.012) % 1) * (trail.length - 1)
      const k = Math.floor(along)
      const a = trail[k]
      const b = trail[Math.min(k + 1, trail.length - 1)]
      const f = along - k
      const dx = b.x - a.x
      const dz = b.z - a.z
      const length = Math.hypot(dx, dz) || 1
      const out = spark.side * 1.4
      const twinkle = 0.5 + 0.5 * Math.sin(t * 2.3 + spark.phase)
      positions.setXYZ(
        i,
        a.x + dx * f - (dz / length) * out,
        a.y + (b.y - a.y) * f + 0.35 + 0.35 * Math.sin(t * 0.9 + spark.phase) + twinkle * 0.1,
        a.z + dz * f + (dx / length) * out,
      )
    })
    positions.needsUpdate = true
    material.opacity = 0.75 + 0.25 * Math.sin(t * 1.3)
  })
  useLayoutEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  return <points geometry={geometry} material={material} frustumCulled={false} />
}

// --- Signposts ---

/** A board's lettering, drawn once onto a canvas. */
const signTexture = (text) => {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 80
  const context = canvas.getContext('2d')
  context.fillStyle = '#e8c58f'
  context.fillRect(0, 0, 256, 80)
  context.fillStyle = '#4a2e18'
  context.font = '700 44px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, 128, 42)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** A wooden post with arrow boards, each turned toward where it points: `{ text, toward: {x, z} }`. */
function Signpost({ at, boards }) {
  const ground = useMemo(() => heightAt(at.x, at.z), [at])
  const faces = useMemo(() => boards.map(({ text }) => new THREE.MeshBasicMaterial({ map: signTexture(text) })), [boards])
  useLayoutEffect(
    () => () => {
      for (const face of faces) {
        face.map.dispose()
        face.dispose()
      }
    },
    [faces],
  )
  return (
    <group position={[at.x, ground, at.z]}>
      <Part geometry={post} color="#6b4a2e" position={[0, 0.9, 0]} scale={[1, 1.8, 1]} />
      {boards.map(({ toward }, i) => {
        // The board runs along its arrow, pointing the way from the post
        const heading = Math.atan2(toward.x - at.x, toward.z - at.z)
        return (
          <group key={i} position={[0, 1.55 - i * 0.42, 0]} rotation-y={heading - Math.PI / 2}>
            <Part geometry={board} color="#c99a5b" position={[0.55, 0, 0]} scale={[1.1, 1, 1]} />
            {[-1, 1].map((side) => (
              <mesh key={side} geometry={boardFace} material={faces[i]} position={[0.55, 0, side * 0.035]} rotation-y={side < 0 ? Math.PI : 0} />
            ))}
          </group>
        )
      })}
    </group>
  )
}

const CAVE_WAY = { x: CAVE.x, z: CAVE.z }
const FALLS_WAY = { x: FALLS.x, z: FALLS.z }
const SIGNS = [
  { at: { x: -8, z: 49.5 }, boards: [{ text: 'Volcano', toward: VOLCANO }] },
  { at: { x: -11.5, z: 31.5 }, boards: [{ text: 'Cave', toward: CAVE_WAY }, { text: 'Waterfall', toward: FALLS_WAY }] },
]

export default function Volcano() {
  const floor = useMemo(() => heightAt(VOLCANO.x, VOLCANO.z), [])
  const rim = useMemo(() => heightAt(VOLCANO.x + 6.5, VOLCANO.z), [])
  return (
    <>
      <Lava floor={floor} rim={rim} />
      <Embers floor={floor} rim={rim} />
      <Smoke rim={rim} />
      <Cave />
      <GoldenTrail />
      {SIGNS.map((sign, i) => (
        <Signpost key={i} {...sign} />
      ))}
    </>
  )
}
