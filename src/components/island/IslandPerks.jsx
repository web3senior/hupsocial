'use client'

/**
 * @file components/island/IslandPerks.jsx
 * @description What an upgraded mini island shows (config/islandLevels.js): fireflies over its
 * grass from level 2 (faint by day, bright at night), a tall flag from level 3, a dock out to sea from level 4 (walkable: terrain's
 * setOpenDocks), and at level 5 a golden beacon at the dock's end that's seen across the sea. Where
 * each stands comes from terrain's plotPerks, worked out once per island. Drawn in world space.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { hasPerk } from '@/config/islandLevels'
import { SKY_UNIFORMS } from './daylight'
import { GlowSpot } from './GlowLights'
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
    </>
  )
}
