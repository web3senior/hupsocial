'use client'

/**
 * @file components/island/IslandPerks.jsx
 * @description What an upgraded mini island shows (config/islandLevels.js): fireflies over its
 * grass from level 2 (faint by day, bright at night), a tall flag from level 3, a dock out to sea from level 4 (walkable: terrain's
 * setOpenDocks), at level 5 a golden beacon at the dock's end that's seen across the sea, and at
 * level 6 the treasure coast: gems glinting in the sand and two sandbars out at sea with a
 * half-buried crate, barrels, boulders, a glowing marker and a palm (walkable: setOpenSandbars). For
 * looks only. Where each stands comes from terrain's plotPerks, worked out once per island. Drawn in world space.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { hasPerk } from '@/config/islandLevels'
import { SKY_UNIFORMS } from './daylight'
import { GlowSpot, Halo } from './GlowLights'
import { Palms } from './Scenery'
import { PALETTE, toon } from './toon'
import { beaconTower, cargo, flagStaff, jetty, markerTower, treasureBeach, treasureGems } from './harbourModels'
import { visitorDistance, visitorPosition } from './visitor'
import { heightAt, plotPerks } from './terrain'

// --- The fireflies ---

const FIREFLY_COUNT = 26
const FIREFLY_GLOW = ['#d9ff6a', '#ffc756', '#87ffdf'].map(color => new THREE.Color(color))
const TRAIL = 4
const painted = toon('#ffffff', { vertexColors: true })

// One soft dot, shared by every swarm; drawn on first use, never on the server
let fireflyMaterial = null
const fireflyMaterialFor = () => {
  if (fireflyMaterial) return fireflyMaterial
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, 'rgba(255,255,255,1)')
  fade.addColorStop(0.25, 'rgba(255,255,255,0.8)')
  fade.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 64, 64)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  fireflyMaterial = new THREE.PointsMaterial({ map, size: 0.42, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  return fireflyMaterial
}

/** A little random from a seed, so every visitor sees the same swarm. */
const seeded = (seed) => {
  let state = seed * 9301 + 49297
  return () => {
    state = (state * 9301 + 49297) % 233280
    return state / 233280
  }
}

/**
 * Fireflies drifting low over an island's grass, each on its own lazy loop and blinking on its own
 * beat. They're always there, barely seen in daylight; as night falls (the sky's uNight) they glow.
 */
function Fireflies({ swarm, seed }) {
  const flies = useMemo(() => {
    const random = seeded(seed)
    return Array.from({ length: FIREFLY_COUNT }, () => {
      const angle = random() * Math.PI * 2
      const r = Math.sqrt(random()) * swarm.radius
      const x = swarm.x + Math.cos(angle) * r
      const z = swarm.z + Math.sin(angle) * r
      return { x, z, y: heightAt(x, z) + 0.5 + random() * 1.6, reach: 0.5 + random() * 0.9, speed: 0.25 + random() * 0.45, phase: random() * 100, blink: 1.2 + random() * 2.2 }
    })
  }, [swarm, seed])
  const geometry = useMemo(() => {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FIREFLY_COUNT * TRAIL * 3), 3))
    shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(FIREFLY_COUNT * TRAIL * 3), 3))
    return shape
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const points = useRef(null)
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame(({ clock, scene }) => {
    if (!points.current) return
    const t = motion.matches ? 0 : clock.elapsedTime
    const visitor = motion.matches ? null : visitorPosition(scene, t)
    const { position, color } = points.current.geometry.attributes
    // Faint specks by day, full glow at night
    const glow = 0.22 + 0.78 * SKY_UNIFORMS.uNight.value
    flies.forEach((fly, i) => {
      const near = 1 - THREE.MathUtils.smoothstep(visitorDistance(visitor, fly.x, fly.z), 0.8, 3.8)
      const shade = FIREFLY_GLOW[i % FIREFLY_GLOW.length]
      const lit = glow * (0.56 + 0.43 * Math.sin(t * fly.blink + fly.phase) + near * 0.38)
      // Short trails follow the same path. The whole swarm lights in one batch.
      for (let k = 0; k < TRAIL; k++) {
        const s = (t - k * 0.115) * fly.speed + fly.phase
        const strength = lit * (1 - k / TRAIL) ** 3
        const j = i * TRAIL + k
        position.setXYZ(j, fly.x + Math.sin(s) * fly.reach, fly.y + Math.sin(s * 1.7) * 0.3 + near * 0.78, fly.z + Math.cos(s * 0.8) * fly.reach)
        color.setXYZ(j, shade.r * strength, shade.g * strength, shade.b * strength)
      }
    })
    position.needsUpdate = true
    color.needsUpdate = true
  })
  return <points ref={points} geometry={geometry} material={fireflyMaterialFor()} renderOrder={2} frustumCulled={false} />
}

// --- The flag ---

const FLAG = { pole: 6.2, width: 2.44, height: 1.29 }
const flagShapes = {
  pole: flagStaff(FLAG.pole, false),
  golden: flagStaff(FLAG.pole, true),
  // Hung from its left edge, so it swings about the pole
  cloth: new THREE.PlaneGeometry(FLAG.width, FLAG.height, 20, 6).translate(FLAG.width / 2, 0, 0),
}

/** A compass rose with a contrast hoist and two stitched borders. */
const flagTexture = (field) => {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const g = canvas.getContext('2d')
  g.fillStyle = field
  g.fillRect(0, 0, 512, 256)
  g.fillStyle = '#183857'
  g.fillRect(0, 0, 62, 256)
  g.fillStyle = '#fff2ca'
  g.fillRect(62, 0, 9, 256)
  for (const y of [10, 238]) g.fillRect(0, y, 512, 8)
  g.translate(240, 128)
  g.beginPath()
  g.arc(0, 0, 76, 0, Math.PI * 2)
  g.fillStyle = '#164561'
  g.fill()
  g.strokeStyle = '#ffeda9'
  g.lineWidth = 6
  g.stroke()
  for (let k = 0; k < 8; k++) {
    g.beginPath()
    g.moveTo(-17, -15)
    g.lineTo(0, k % 2 ? -62 : -102)
    g.lineTo(17, -15)
    g.lineTo(0, 0)
    g.fillStyle = k % 2 ? '#fdb749' : '#fff8d8'
    g.fill()
    g.rotate(Math.PI / 4)
  }
  g.beginPath()
  g.arc(0, 0, 18, 0, Math.PI * 2)
  g.fillStyle = '#36dac8'
  g.fill()
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}
const flagMaterials = new Map()
const flagMaterial = (field) => {
  if (!flagMaterials.has(field)) flagMaterials.set(field, new THREE.MeshToonMaterial({ map: flagTexture(field), side: THREE.DoubleSide }))
  return flagMaterials.get(field)
}

function Flag({ x, z, golden, seed }) {
  const cloth = useRef(null)
  const base = flagShapes.cloth.attributes.position
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const y = heightAt(x, z)
  useFrame(({ clock }) => {
    const mesh = cloth.current
    if (!mesh) return
    // A ripple along the cloth, stronger toward its free end
    const position = mesh.geometry.attributes.position
    const t = (motion.matches ? 0 : clock.elapsedTime * 2.9) + seed
    for (let i = 0; i < position.count; i++) {
      const along = base.getX(i) / FLAG.width
      const h = base.getY(i)
      const notch = along ** 6 * (1 - 2 * Math.abs(h) / FLAG.height)
      const wave = t - along * 6 + h * 0.45
      position.setXYZ(i, base.getX(i) - 0.5 * notch, h + (0.085 * Math.sin(wave) - 0.072) * along, 0.24 * Math.cos(wave) * along)
    }
    position.needsUpdate = true
    mesh.geometry.computeVertexNormals()
  })
  // Each flag its own cloth, since each ripples on its own
  const geometry = useMemo(() => flagShapes.cloth.clone(), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <group position={[x, y, z]}>
      <mesh geometry={golden ? flagShapes.golden : flagShapes.pole} material={painted} castShadow />
      <mesh ref={cloth} geometry={geometry} material={flagMaterial(golden ? '#e0a526' : '#d9487a')} position-y={FLAG.pole - FLAG.height / 2 - 0.1} castShadow />
    </group>
  )
}

// --- The dock ---

function Dock({ dock, beacon }) {
  const length = Math.hypot(dock.end.x - dock.start.x, dock.end.z - dock.start.z)
  const turn = Math.atan2(dock.end.x - dock.start.x, dock.end.z - dock.start.z)
  const mid = { x: (dock.start.x + dock.end.x) / 2, z: (dock.start.z + dock.end.z) / 2 }
  const boards = useMemo(() => jetty(dock.width, length), [dock.width, length])
  useEffect(() => () => boards.dispose(), [boards])
  return (
    <group position={[mid.x, dock.deck, mid.z]} rotation-y={turn}>
      <mesh geometry={boards} material={painted} castShadow receiveShadow />
      {beacon && <Beacon z={length / 2 - 0.5} />}
    </group>
  )
}

// --- The beacon ---

const beaconShapes = {
  stand: beaconTower(),
  orb: new THREE.OctahedronGeometry(0.355).scale(1, 1.23, 1),
  beam: new THREE.CylinderGeometry(0.18, 0.37, 26, 16, 1, true).translate(0, 13, 0),
}
const beamMaterial = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })

function Beacon({ z }) {
  const orb = useRef(null)
  useFrame(({ clock }) => {
    if (!orb.current) return
    orb.current.rotation.y = clock.elapsedTime * 0.8
    orb.current.position.y = 2.47 + Math.sin(clock.elapsedTime * 1.6) * 0.05
  })
  return (
    <group position={[0, 0, z]}>
      <mesh geometry={beaconShapes.stand} material={painted} castShadow />
      <mesh ref={orb} geometry={beaconShapes.orb} material={toon('#fff1b8', { emissive: '#ffcf4a' })} position-y={2.47} />
      <mesh geometry={beaconShapes.beam} material={beamMaterial} position-y={2.48} renderOrder={2} />
      <GlowSpot position={[0, 2.47, 0]} color="#ffd76a" intensity={4} distance={10} pulse halo={2.4} />
    </group>
  )
}

// --- The treasure coast ---

const GEM_COLORS = [
  { color: '#df79ff', glow: '#772cba' },
  { color: '#5ee8a4', glow: '#1fb46e' },
  { color: '#7fe3f0', glow: '#2aa9c4' },
  { color: '#ffd468', glow: '#d99a1c' },
]
const SPARKLE = new THREE.Color('#fff6d8')
const MARKER_GLOW = '#6ff2c4'

const treasureShapes = {
  gems: GEM_COLORS.map(({ color }) => treasureGems(color)),
  beach: treasureBeach(),
  boulder: new THREE.DodecahedronGeometry(0.62, 0),
  crate: cargo(true),
  barrel: cargo(false),
  post: markerTower(),
  lamp: new THREE.OctahedronGeometry(0.24, 0),
  foam: new THREE.RingGeometry(1, 1.35, 28).rotateX(-Math.PI / 2),
}
const foamMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })

/** Sandbar coordinates are local to the bar. Only beach gems sample world terrain. */
function GemCluster({ gem, tint, y = heightAt(gem.x, gem.z) }) {
  const index = tint % GEM_COLORS.length
  const material = toon('#ffffff', { emissive: GEM_COLORS[index].glow, vertexColors: true })
  return (
    <mesh geometry={treasureShapes.gems[index]} material={material} position={[gem.x, y - 0.06, gem.z]} rotation-y={gem.turn} scale={gem.size} castShadow />
  )
}

/** A crate sunk at a tilt into the sand, its slats showing. */
function Crate({ position, rotation }) {
  return <mesh position={position} rotation={rotation} geometry={treasureShapes.crate} material={painted} castShadow />
}

function Barrel({ position, rotation }) {
  return <mesh position={position} rotation={rotation} geometry={treasureShapes.barrel} material={painted} castShadow />
}

function Marker({ position }) {
  const lamp = useRef(null)
  useFrame(({ clock }) => {
    if (!lamp.current) return
    lamp.current.rotation.y = clock.elapsedTime * 0.9
    lamp.current.position.y = 2.55 + Math.sin(clock.elapsedTime * 1.8) * 0.06
  })
  return (
    <group position={position}>
      <mesh geometry={treasureShapes.post} material={painted} castShadow />
      <mesh ref={lamp} geometry={treasureShapes.lamp} material={toon('#c9fff0', { emissive: MARKER_GLOW, flat: true })} position-y={2.55} />
      <Halo position={[0, 2.55, 0]} color={MARKER_GLOW} size={2.2} pulse />
    </group>
  )
}

/**
 * One sandbar: a low mound of sand with a wet rim and a ring of foam. The first carries the
 * half-buried crate, a fallen barrel, boulders and the marker; the second a palm, a crate and barrel
 * standing, and a cluster of gems. Turned to face out from its island.
 */
function Sandbar({ bar, seed }) {
  const r = bar.radius
  const props = bar.kind === 0
  return (
    <group position={[bar.x, 0, bar.z]} rotation-y={-bar.angle}>
      <mesh material={toon(PALETTE.sand, { flat: true })} position-y={bar.top - 0.8} receiveShadow>
        <cylinderGeometry args={[r, r + 0.9, 1.6, 9]} />
      </mesh>
      <mesh material={toon(PALETTE.shore, { flat: true })} position-y={0.02}>
        <cylinderGeometry args={[r + 0.45, r + 0.45, 0.04, 9]} />
      </mesh>
      <mesh geometry={treasureShapes.foam} material={foamMaterial} position-y={0.05} scale={r + 0.4} renderOrder={1} />
      <mesh geometry={treasureShapes.beach} material={painted} position-y={bar.top} castShadow />
      {props ? (
        <>
          <Crate position={[r * 0.22, bar.top + 0.12, 0.35]} rotation={[0.22, 0.5, 0.18]} />
          <Barrel position={[-0.9, bar.top + 0.28, 0.75]} rotation={[0, 0.4, Math.PI / 2]} />
          <mesh geometry={treasureShapes.boulder} material={toon(PALETTE.rock, { flat: true })} position={[-0.75, bar.top + 0.1, -0.85]} rotation={[0.3, seed, 0.2]} castShadow />
          <mesh geometry={treasureShapes.boulder} material={toon(PALETTE.rock, { flat: true })} position={[-0.05, bar.top + 0.02, -1.25]} rotation={[0.7, seed * 2, 0]} scale={0.6} />
          <Marker position={[r * 0.45, bar.top, -0.9]} />
        </>
      ) : (
        <>
          <Crate position={[0.7, bar.top + 0.3, -0.45]} rotation={[0, 0.3, 0]} />
          <Barrel position={[-0.25, bar.top + 0.42, -0.95]} rotation={[0, 0, 0]} />
          <GemCluster gem={{ x: 0, z: 0, turn: seed, size: 1.1 }} tint={seed} y={bar.top} />
        </>
      )}
    </group>
  )
}

/** Soft sparks that wink on and off over every gem and marker, brighter at night. */
function Sparkles({ points: spots, seed }) {
  const sparkles = useRef(null)
  const geometry = useMemo(() => {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(spots.flatMap((spot) => [spot.x, spot.y, spot.z])), 3))
    shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(spots.length * 3), 3))
    return shape
  }, [spots])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ clock }) => {
    const color = sparkles.current.geometry.attributes.color
    const t = clock.elapsedTime
    const glow = 0.55 + 0.45 * SKY_UNIFORMS.uNight.value
    for (let i = 0; i < spots.length; i++) {
      // Sharp, short glints: dark most of the time, flashing on its own beat
      const wave = Math.sin(t * (1.3 + (i % 5) * 0.37) + i * 2.1 + seed)
      const lit = glow * Math.max(0, wave) ** 6
      color.setXYZ(i, SPARKLE.r * lit, SPARKLE.g * lit, SPARKLE.b * lit)
    }
    color.needsUpdate = true
  })
  return <points ref={sparkles} geometry={geometry} material={fireflyMaterialFor()} renderOrder={2} frustumCulled={false} />
}

/** Everything the treasure level adds to one island. */
function TreasureCoast({ perks, seed }) {
  const { gems, sandbars } = perks
  // A palm on the second sandbar, in world space (Palms leans each one out to sea)
  const palms = useMemo(
    () =>
      sandbars
        .filter((bar) => bar.kind === 1)
        .map((bar) => {
          const angle = bar.angle + 0.5
          const x = bar.x - Math.cos(angle) * bar.radius * 0.45
          const z = bar.z - Math.sin(angle) * bar.radius * 0.45
          return { x, z, y: bar.top, size: 0.62, turn: seed * 0.7 }
        }),
    [sandbars, seed],
  )
  const sparkles = useMemo(
    () => [
      ...gems.map((gem) => ({ x: gem.x, y: heightAt(gem.x, gem.z) + 0.75 * gem.size, z: gem.z })),
      ...sandbars.map((bar) => ({ x: bar.x, y: bar.top + 1.1, z: bar.z })),
    ],
    [gems, sandbars],
  )
  return (
    <>
      {gems.map((gem, i) => (
        <GemCluster key={i} gem={gem} tint={seed + i} />
      ))}
      {sandbars.map((bar) => (
        <Sandbar key={bar.kind} bar={bar} seed={seed} />
      ))}
      {palms.length > 0 && <Palms palms={palms} />}
      <Sparkles points={sparkles} seed={seed} />
    </>
  )
}

// --- One island's perks ---

/**
 * @param {number} props.plotId
 * @param {number} props.level the island's level
 */
export default function IslandPerks({ plotId, level }) {
  const perks = plotPerks(plotId)
  if (!perks || level < 2) return null
  return (
    <>
      {hasPerk(level, 'fireflies') && <Fireflies swarm={perks.fireflies} seed={plotId} />}
      {hasPerk(level, 'flag') && <Flag x={perks.flag.x} z={perks.flag.z} golden={hasPerk(level, 'beacon')} seed={plotId} />}
      {hasPerk(level, 'dock') && perks.dock && <Dock dock={perks.dock} beacon={hasPerk(level, 'beacon')} />}
      {hasPerk(level, 'treasure') && <TreasureCoast perks={perks} seed={plotId} />}
    </>
  )
}
