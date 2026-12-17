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
import { PALETTE, outline, toon } from './toon'
import { heightAt, plotPerks } from './terrain'

// --- The fireflies ---

const FIREFLY_COUNT = 26
const FIREFLY_GLOW = new THREE.Color('#d9ff6a')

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
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FIREFLY_COUNT * 3), 3))
    shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(FIREFLY_COUNT * 3), 3))
    return shape
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const points = useRef(null)
  useFrame(({ clock }) => {
    if (!points.current) return
    const t = clock.elapsedTime
    const { position, color } = points.current.geometry.attributes
    // Faint specks by day, full glow at night
    const glow = 0.18 + 0.82 * SKY_UNIFORMS.uNight.value
    flies.forEach((fly, i) => {
      const s = t * fly.speed + fly.phase
      position.setXYZ(i, fly.x + Math.sin(s) * fly.reach, fly.y + Math.sin(s * 1.7) * 0.3, fly.z + Math.cos(s * 0.8) * fly.reach)
      // A slow blink: mostly lit, dipping dark now and then
      const lit = glow * Math.max(0.08, Math.min(1, 0.5 + Math.sin(t * fly.blink + fly.phase) * 0.9))
      color.setXYZ(i, FIREFLY_GLOW.r * lit, FIREFLY_GLOW.g * lit, FIREFLY_GLOW.b * lit)
    })
    position.needsUpdate = true
    color.needsUpdate = true
  })
  return <points ref={points} geometry={geometry} material={fireflyMaterialFor()} renderOrder={2} frustumCulled={false} />
}

// --- The flag ---

const FLAG = { pole: 6.2, width: 1.9, height: 1.15 }
const flagShapes = {
  pole: new THREE.CylinderGeometry(0.07, 0.09, FLAG.pole, 8).translate(0, FLAG.pole / 2, 0),
  knob: new THREE.SphereGeometry(0.16, 12, 8),
  // Hung from its left edge, so it swings about the pole
  cloth: new THREE.PlaneGeometry(FLAG.width, FLAG.height, 12, 1).translate(FLAG.width / 2, 0, 0),
}

/** The flag's cloth, drawn once per colour: a field and a big star. */
const flagTexture = (field) => {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 156
  const g = canvas.getContext('2d')
  g.fillStyle = field
  g.fillRect(0, 0, 256, 156)
  g.fillStyle = '#ffffff'
  g.font = '700 110px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('★', 128, 84)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
const flagMaterials = new Map()
const flagMaterial = (field) => {
  if (!flagMaterials.has(field)) flagMaterials.set(field, new THREE.MeshToonMaterial({ map: flagTexture(field), side: THREE.DoubleSide }))
  return flagMaterials.get(field)
}

function Flag({ x, z, golden, seed }) {
  const cloth = useRef(null)
  const base = useRef(null)
  const y = heightAt(x, z)
  useFrame(({ clock }) => {
    const mesh = cloth.current
    if (!mesh) return
    // A ripple along the cloth, stronger toward its free end
    const position = mesh.geometry.attributes.position
    if (!base.current) base.current = Float32Array.from(position.array)
    const t = clock.elapsedTime * 3.2 + seed
    for (let i = 0; i < position.count; i++) {
      const along = base.current[i * 3] / FLAG.width
      position.setZ(i, Math.sin(t - along * 5) * 0.16 * along)
    }
    position.needsUpdate = true
  })
  // Each flag its own cloth, since each ripples on its own
  const geometry = useMemo(() => flagShapes.cloth.clone(), [])
  return (
    <group position={[x, y, z]}>
      <mesh geometry={flagShapes.pole} material={toon('#eceae4')} castShadow />
      <mesh geometry={flagShapes.knob} material={toon(golden ? '#f2c14e' : '#d9d4c8')} position-y={FLAG.pole + 0.1} />
      <mesh ref={cloth} geometry={geometry} material={flagMaterial(golden ? '#e0a526' : '#d9487a')} position-y={FLAG.pole - FLAG.height / 2 - 0.1} castShadow />
    </group>
  )
}

// --- The dock ---

const dockShapes = {
  deck: new THREE.BoxGeometry(1, 0.14, 1),
  post: new THREE.CylinderGeometry(0.11, 0.11, 1, 8),
  plank: new THREE.BoxGeometry(0.04, 0.02, 1),
}
const POST_EVERY = 2.2

function Dock({ dock, beacon }) {
  const length = Math.hypot(dock.end.x - dock.start.x, dock.end.z - dock.start.z)
  const turn = Math.atan2(dock.end.x - dock.start.x, dock.end.z - dock.start.z)
  const mid = { x: (dock.start.x + dock.end.x) / 2, z: (dock.start.z + dock.end.z) / 2 }
  // Posts down each side into the water (only where it's under the deck, not on the sand)
  const posts = useMemo(() => {
    const list = []
    for (let along = POST_EVERY; along <= length + 0.01; along += POST_EVERY) {
      for (const side of [-1, 1]) {
        const local = { x: (side * (dock.width / 2 - 0.12)), z: along - length / 2 }
        list.push(local)
      }
    }
    return list
  }, [length, dock.width])
  const seams = useMemo(() => Array.from({ length: Math.floor(length / 0.55) }, (_, i) => -length / 2 + 0.55 * (i + 1)), [length])
  return (
    <group position={[mid.x, dock.deck, mid.z]} rotation-y={turn}>
      <mesh geometry={dockShapes.deck} material={toon(PALETTE.wood)} scale={[dock.width, 1, length]} position-y={-0.07} castShadow receiveShadow />
      <mesh geometry={dockShapes.deck} material={outline(PALETTE.wood)} scale={[dock.width, 1, length]} position-y={-0.07} />
      {/* The gaps between planks, across the deck */}
      {seams.map((z) => (
        <mesh key={z} geometry={dockShapes.plank} material={toon(PALETTE.woodDark)} position={[0, 0.005, z]} rotation-y={Math.PI / 2} scale={[1, 1, dock.width - 0.05]} />
      ))}
      {posts.map((post) => (
        <mesh key={`${post.x}:${post.z}`} geometry={dockShapes.post} material={toon(PALETTE.woodDark)} position={[post.x, -0.9, post.z]} scale={[1, 1.9, 1]} />
      ))}
      {beacon && <Beacon z={length / 2 - 0.5} />}
    </group>
  )
}

// --- The beacon ---

const beaconShapes = {
  stand: new THREE.CylinderGeometry(0.16, 0.24, 1.8, 10).translate(0, 0.9, 0),
  bowl: new THREE.CylinderGeometry(0.42, 0.2, 0.3, 14),
  orb: new THREE.IcosahedronGeometry(0.34, 1),
  beam: new THREE.CylinderGeometry(0.28, 0.5, 26, 16, 1, true).translate(0, 13, 0),
}
const beamMaterial = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })

function Beacon({ z }) {
  const orb = useRef(null)
  useFrame(({ clock }) => {
    if (!orb.current) return
    orb.current.rotation.y = clock.elapsedTime * 0.8
    orb.current.position.y = 2.25 + Math.sin(clock.elapsedTime * 1.6) * 0.05
  })
  return (
    <group position={[0, 0, z]}>
      <mesh geometry={beaconShapes.stand} material={toon('#b8862f')} castShadow />
      <mesh geometry={beaconShapes.bowl} material={toon('#e0a526')} position-y={1.9} />
      <mesh ref={orb} geometry={beaconShapes.orb} material={toon('#fff1b8', { emissive: '#ffcf4a' })} position-y={2.25} />
      <mesh geometry={beaconShapes.beam} material={beamMaterial} position-y={2.3} renderOrder={2} />
      <GlowSpot position={[0, 2.25, 0]} color="#ffd76a" intensity={4} distance={10} pulse halo={2.4} />
    </group>
  )
}

// --- The treasure coast ---

const GEM_COLORS = [
  { color: '#5ee8a4', glow: '#1fb46e' },
  { color: '#5ee8a4', glow: '#1fb46e' },
  { color: '#7fe3f0', glow: '#2aa9c4' },
  { color: '#ffd468', glow: '#d99a1c' },
]
const SPARKLE = new THREE.Color('#fff6d8')
const MARKER_GLOW = '#6ff2c4'

const treasureShapes = {
  // A crystal: a long eight-faced point standing on the sand
  crystal: new THREE.OctahedronGeometry(0.2, 0).scale(1, 2.6, 1).translate(0, 0.32, 0),
  pebble: new THREE.DodecahedronGeometry(0.2, 0).scale(1.2, 0.55, 1),
  boulder: new THREE.DodecahedronGeometry(0.62, 0),
  crate: new THREE.BoxGeometry(0.95, 0.95, 0.95),
  slat: new THREE.BoxGeometry(1.0, 0.12, 0.98),
  barrel: new THREE.CylinderGeometry(0.33, 0.33, 0.9, 12),
  hoop: new THREE.CylinderGeometry(0.35, 0.35, 0.07, 12),
  post: new THREE.CylinderGeometry(0.07, 0.09, 2.3, 8).translate(0, 1.15, 0),
  lamp: new THREE.OctahedronGeometry(0.24, 0),
  foam: new THREE.RingGeometry(1, 1.35, 28).rotateX(-Math.PI / 2),
}
const foamMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })

/** Three crystals and a pebble, leaning every which way, where `gem` lies on the beach. */
function GemCluster({ gem, tint }) {
  const y = heightAt(gem.x, gem.z)
  const look = GEM_COLORS[tint % GEM_COLORS.length]
  const material = toon(look.color, { emissive: look.glow, flat: true })
  return (
    <group position={[gem.x, y - 0.06, gem.z]} rotation-y={gem.turn} scale={gem.size}>
      <mesh geometry={treasureShapes.crystal} material={material} rotation={[0.12, 0, -0.18]} castShadow />
      <mesh geometry={treasureShapes.crystal} material={material} position={[0.22, 0, 0.08]} rotation={[0, 0.6, 0.55]} scale={0.7} />
      <mesh geometry={treasureShapes.crystal} material={material} position={[-0.18, 0, 0.16]} rotation={[0.45, 0, 0.2]} scale={0.6} />
      <mesh geometry={treasureShapes.pebble} material={toon(PALETTE.rock, { flat: true })} position={[0.05, 0.02, -0.24]} />
    </group>
  )
}

/** A crate sunk at a tilt into the sand, its slats showing. */
function Crate({ position, rotation }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={treasureShapes.crate} material={toon(PALETTE.wood)} castShadow />
      <mesh geometry={treasureShapes.crate} material={outline(PALETTE.wood)} />
      <mesh geometry={treasureShapes.slat} material={toon(PALETTE.woodDark)} position-y={0.3} />
      <mesh geometry={treasureShapes.slat} material={toon(PALETTE.woodDark)} position-y={-0.3} />
    </group>
  )
}

/** A weathered barrel with its two dark hoops, standing or lying on its side. */
function Barrel({ position, rotation }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={treasureShapes.barrel} material={toon('#a87a4c')} castShadow />
      <mesh geometry={treasureShapes.barrel} material={outline('#a87a4c')} />
      <mesh geometry={treasureShapes.hoop} material={toon('#5b5550')} position-y={0.27} />
      <mesh geometry={treasureShapes.hoop} material={toon('#5b5550')} position-y={-0.27} />
    </group>
  )
}

/** The marker post: a slim pole topped by a glowing crystal that turns slowly, seen from far off. */
function Marker({ position }) {
  const lamp = useRef(null)
  useFrame(({ clock }) => {
    if (!lamp.current) return
    lamp.current.rotation.y = clock.elapsedTime * 0.9
    lamp.current.position.y = 2.55 + Math.sin(clock.elapsedTime * 1.8) * 0.06
  })
  return (
    <group position={position}>
      <mesh geometry={treasureShapes.post} material={toon('#efe6d2')} castShadow />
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
          <GemCluster gem={{ x: 0, z: 0, turn: seed, size: 1.1 }} tint={seed} />
        </>
      )}
    </group>
  )
}

/** Soft sparks that wink on and off over every gem and marker, brighter at night. */
function Sparkles({ points: spots, seed }) {
  const geometry = useMemo(() => {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(spots.flatMap((spot) => [spot.x, spot.y, spot.z])), 3))
    shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(spots.length * 3), 3))
    return shape
  }, [spots])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ clock }) => {
    const color = geometry.attributes.color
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
  return <points geometry={geometry} material={fireflyMaterialFor()} renderOrder={2} frustumCulled={false} />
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
