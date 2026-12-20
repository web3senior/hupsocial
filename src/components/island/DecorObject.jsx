'use client'

/**
 * @file components/island/DecorObject.jsx
 * @description One object on an island, in the toon look: starter kit items (config/islandDecor)
 * built from simple shapes with ink outlines, or from propBuilders, and NFT frames (ShowcaseFrame).
 * `onPointerDown` lets the editor pick an object up; `onShowcase` opens a frame's NFT when tapped.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { isShowcase } from '@/config/islandShowcase'
import { footprintOf } from '@/lib/islandLayout'
import { makePalmFrond } from './palmFrond'
import { beachFurniture } from './beachModels'
import { cottage } from './sceneryModels'
import { SKY_UNIFORMS } from './daylight'
import { findStarter } from '@/config/islandDecor'
import { buildGlobeProp, disposeGlobeProp } from './propKit'
import ShowcaseFrame from './ShowcaseFrame'
import { GlowSpot } from './GlowLights'
import { PALETTE, outline, toon } from './toon'

// --- Shapes, shared by every copy ---

let shapes = null
const shape = () => {
  shapes ??= {
    trunk: new THREE.CylinderGeometry(0.2, 0.26, 0.95, 10),
    frond: makePalmFrond(),
    amber: new THREE.IcosahedronGeometry(1, 0),
    ball: new THREE.SphereGeometry(1, 18, 12),
    rock: new THREE.SphereGeometry(1, 10, 8),
    box: new THREE.BoxGeometry(1, 1, 1),
    cylinder: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.ConeGeometry(1, 1, 16),
    log: new THREE.CylinderGeometry(0.12, 0.12, 1, 8),
    flame: new THREE.ConeGeometry(0.3, 0.75, 10),
    glint: new THREE.OctahedronGeometry(1, 0),
  }
  return shapes
}

/** A toon shape with its outline. */
function Bit({ geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1, line = true, emissive = null }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={toon(color, emissive ? { emissive } : {})} castShadow receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * A toon prop (a sunbather, a flamingo…) from components/island/propBuilders, in island metres.
 * Its animators, if any, run each frame.
 */
export function GlobeProp({ type, variant = 0, umbrella = false, seed = 1 }) {
  const built = useMemo(() => buildGlobeProp(type, { variant, umbrella, seed }), [type, variant, umbrella, seed])
  useEffect(() => () => built && disposeGlobeProp(built.object), [built])
  useFrame(({ clock }, delta) => {
    if (built?.animators.length) for (const animate of built.animators) animate(clock.elapsedTime, delta)
  })
  if (!built) return null
  return <primitive object={built.object} />
}

// A shared radial fade under placed objects also grounds them in diffuse evening light.
const contact = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2)
const fade = new Float32Array(contact.attributes.position.count * 4).fill(1)
for (let i = 0; i < contact.attributes.position.count; i++) fade[i * 4 + 3] = i === 0 ? 0.26 : 0
contact.setAttribute('color', new THREE.BufferAttribute(fade, 4))
const shadow = new THREE.MeshBasicMaterial({ color: '#453735', vertexColors: true, transparent: true, depthWrite: false })
const skipPicking = () => {}

// --- Crystal cluster ---

const crystalShapes = new Map()
/**
 * A six-sided crystal one unit tall standing on y = 0: a prism with a pointed cap, coloured deep
 * at the foot and pale toward the tip so its facets read under the toon bands.
 */
function crystalShape(color) {
  if (!crystalShapes.has(color)) {
    const geometry = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 0.68), new THREE.Vector2(0, 1)], 6)
    const foot = new THREE.Color(color).multiplyScalar(0.6)
    const tip = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.7)
    const position = geometry.attributes.position
    const colors = new Float32Array(position.count * 3)
    const shade = new THREE.Color()
    for (let i = 0; i < position.count; i++) shade.copy(foot).lerp(tip, position.getY(i)).toArray(colors, i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    crystalShapes.set(color, faceted(geometry))
  }
  return crystalShapes.get(color)
}

/**
 * Toon materials can't flat-shade, so facets come from the geometry: `body` is split per face
 * for hard edges, `hull` keeps the smooth original so the ink outline doesn't crack at them.
 */
function faceted(geometry) {
  const body = geometry.toNonIndexed()
  body.computeVertexNormals()
  return { body, hull: geometry }
}

let boulder = null
const glint = new THREE.MeshBasicMaterial({ color: '#ffffff' })

// [x, y, z, tilt, radius, height, colour]: y is the crystal's foot, sunk into the rock
const CRYSTALS = [
  [0, 0.3, 0, 0, 0.2, 1.2, '#b98bff'],
  [0.3, 0.27, 0.1, -0.38, 0.14, 0.8, '#62d2f2'],
  [-0.3, 0.24, -0.05, 0.42, 0.15, 0.75, '#ff9cc2'],
  [0.1, 0.27, 0.3, 0.32, 0.12, 0.6, '#b98bff'],
  [-0.12, 0.24, -0.3, -0.32, 0.11, 0.55, '#62d2f2'],
  [0.28, 0.2, -0.22, -0.5, 0.08, 0.38, '#ff9cc2'],
  [-0.32, 0.2, 0.24, 0.55, 0.08, 0.34, '#62d2f2'],
]

/** Faceted crystals on a faceted rock, a glow that breathes, and glints winking at the tips. */
function CrystalCluster() {
  boulder ??= faceted(new THREE.IcosahedronGeometry(1, 1))
  const glints = useRef(null)
  const tips = useMemo(
    () =>
      CRYSTALS.map(([x, y, z, tilt, , h], i) =>
        new THREE.Vector3(0, h, 0).applyEuler(new THREE.Euler(tilt * 0.6, i, tilt)).add(new THREE.Vector3(x, y, z)).toArray(),
      ),
    [],
  )
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    glints.current?.children.forEach((star, i) => {
      const size = 0.001 + (i < 3 ? 0.08 : 0.05) * Math.max(0, Math.sin(t * 1.2 + i * 2.4)) ** 8
      star.scale.set(size, size * 1.82, size)
      star.rotation.set(0, t * 1.5, 0.35 * Math.sin(t * 2 + i))
    })
  })
  return (
    <>
      <group position={[0, 0.2, 0]} scale={[0.72, 0.32, 0.6]}>
        <mesh geometry={boulder.body} material={toon('#9d91b0')} castShadow receiveShadow />
        <mesh geometry={boulder.hull} material={outline('#9d91b0')} />
      </group>
      <group position={[0.42, 0.12, 0.3]} scale={[0.17, 0.12, 0.13]}>
        <mesh geometry={boulder.body} material={toon('#b8adc8')} castShadow />
        <mesh geometry={boulder.hull} material={outline('#b8adc8')} />
      </group>
      {CRYSTALS.map(([x, y, z, tilt, r, h, color], i) => (
        <group key={i} position={[x, y, z]} rotation={[tilt * 0.6, i, tilt]} scale={[r, h, r]}>
          <mesh geometry={crystalShape(color).body} material={toon('#ffffff', { vertexColors: true, emissive: `#${new THREE.Color(color).multiplyScalar(0.3).getHexString()}` })} castShadow={i < 3} />
          <mesh geometry={crystalShape(color).hull} material={outline(color)} />
        </group>
      ))}
      <group ref={glints}>
        {tips.map((tip, i) => (
          <mesh key={i} geometry={shape().glint} material={glint} position={tip} />
        ))}
      </group>
      <GlowSpot position={[0, 1.1, 0]} color="#c9a8ff" intensity={2} distance={5} pulse halo={1.6} haloAt={[0, 0.8, 0]} />
    </>
  )
}

function DecorPalm({ golden }) {
  const s = shape()
  const leaves = golden ? ['#ca8726', '#f4bf42', '#ffe48a'] : [PALETTE.foliageDark, PALETTE.foliage, '#a3df79']
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => {
        const radius = 1 - i * 0.045
        const bark = i % 2 ? PALETTE.trunkDark : PALETTE.trunk
        return (
          <group key={i} position={[0.012 * i * i, 0.45 + i * 0.89, 0]} rotation-z={-0.027 * i}>
            <Bit geometry={s.trunk} color={golden ? '#c48932' : bark} scale={[radius, 1, radius]} />
            <Bit geometry={s.cylinder} color={golden ? '#ffe496' : '#da9e5c'} position={[0, 0.31, 0]} scale={[0.23 * radius, 0.068, 0.23 * radius]} line={false} />
          </group>
        )
      })}
      <group position={[0.37, 5.34, 0]}>
        {Array.from({ length: 11 }, (_, i) => {
          const upper = i >= 7
          const turn = upper ? (i - 7) * Math.PI / 2 + 0.4 : i * Math.PI * 2 / 7
          return (
            <group key={i} rotation-y={turn}>
              <Bit geometry={s.frond} color={leaves[upper ? 2 : i % 2]} rotation={[upper ? -0.5 : 0.08, 0, 0]} scale={upper ? 0.66 : 0.9} emissive={golden ? '#533606' : null} />
            </group>
          )
        })}
        {[0, 2.1, 4.2].map((turn) => (
          <group key={turn} rotation-y={turn}>
            <Bit geometry={golden ? s.amber : s.rock} color={golden ? '#ffae33' : '#855535'} position={[0, -0.22, 0.28]} scale={[0.18, 0.26, 0.18]} emissive={golden ? '#864008' : null} />
          </group>
        ))}
        {golden && <GlowSpot color="#ffe08a" intensity={2} distance={6} halo={1.4} />}
      </group>
    </>
  )
}

const furniture = new Map()
const painted = toon('#ffffff', { vertexColors: true, side: THREE.DoubleSide })
let hut

function BeachHut() {
  hut ??= cottage(true)
  const windows = useRef(null)
  useFrame(() => { windows.current.emissiveIntensity = SKY_UNIFORMS.uNight.value })
  return (
    <group scale={0.78}>
      <mesh geometry={hut.body} material={painted} castShadow receiveShadow />
      <mesh geometry={hut.hull} material={outline('#a56439')} />
      <mesh geometry={hut.windows}>
        <meshToonMaterial ref={windows} color="#36788b" emissive="#ffb747" />
      </mesh>
    </group>
  )
}

function Flames({ y, size }) {
  const fire = useRef(null)
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame(({ clock }) => {
    if (motion.matches) return
    const t = clock.elapsedTime
    fire.current.scale.y = size * (1 + 0.13 * Math.sin(t * 7) + 0.09 * Math.cos(t * 13))
    fire.current.rotation.z = Math.sin(t * 3.8) * 0.13
  })
  return (
    <group ref={fire} position-y={y} scale={size}>
      <Bit geometry={shape().flame} color="#ff9a22" position={[0, 0.37, 0]} emissive="#ff6112" line={false} />
      {[0, 2.094, 4.188].map(angle => (
        <group key={angle} rotation-y={angle}>
          <Bit geometry={shape().flame} color="#ffda59" position={[0, 0.2, 0.18]} rotation={[0.19, 0, 0]} scale={0.59} emissive="#ff8811" line={false} />
          <Bit geometry={shape().glint} color="#fff4b1" position={[0.15, 0.7 + 0.055 * angle, 0.1]} scale={[0.038, 0.09, 0.038]} emissive="#ffa32e" line={false} />
        </group>
      ))}
    </group>
  )
}

/** The starter kit, drawn from shapes (or propBuilders). Each is built standing on y = 0. */
function Starter({ id }) {
  const s = shape()
  const globe = findStarter(id)?.globe
  if (globe) return <GlobeProp type={globe.type} variant={globe.variant} umbrella={globe.umbrella} />
  if (!furniture.has(id)) furniture.set(id, beachFurniture(id))
  const model = furniture.get(id)
  if (model) return <mesh geometry={model} material={painted} receiveShadow castShadow />
  switch (id) {
    case 'palm':
    case 'golden-palm':
      return <DecorPalm golden={id === 'golden-palm'} />
    case 'campfire':
      return (
        <>
          <Bit geometry={s.rock} color="#bc4727" position={[0, 0.14, 0]} scale={[0.44, 0.13, 0.44]} emissive="#9e3414" line={false} />
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const around = (i / 6) * Math.PI * 2
            return <Bit key={i} geometry={s.rock} color={PALETTE.rock} position={[Math.cos(around) * 0.6, 0.1, Math.sin(around) * 0.6]} scale={0.18} />
          })}
          {[0, 1, 2].map((i) => <Bit key={`l${i}`} geometry={s.log} color={PALETTE.trunkDark} position={[0, 0.15, 0]} rotation={[Math.PI / 2, (i / 3) * Math.PI, 0]} />)}
          <Flames y={0.24} size={1} />
          <GlowSpot position={[0, 1, 0]} color="#ffb060" intensity={4} distance={6} halo={1.8} haloAt={[0, 0.55, 0]} />
        </>
      )
    case 'torch':
      return (
        <>
          {[1.46, 1.57, 1.68].map((y) => <Bit key={y} geometry={s.cylinder} color="#d39254" position={[0, y, 0]} scale={[0.105, 0.065, 0.105]} line={false} />)}
          <Bit geometry={s.log} color={PALETTE.trunk} position={[0, 0.9, 0]} scale={[0.8, 1.8, 0.8]} />
          <Bit geometry={s.cylinder} color="#eab25c" position={[0, 1.85, 0]} scale={[0.14, 0.25, 0.14]} />
          <Flames y={1.96} size={0.6} />
          <GlowSpot position={[0, 2.25, 0]} color="#ffb344" intensity={1.6} distance={4} halo={0.9} haloAt={[0, 2.25, 0]} />
        </>
      )
    case 'lamp':
      return (
        <>
          <Bit geometry={s.cylinder} color="#ae7945" position={[0, 2.16, 0]} scale={[0.23, 0.085, 0.23]} />
          <Bit geometry={s.log} color={PALETTE.woodDark} position={[0, 1.1, 0]} scale={[0.7, 2.2, 0.7]} />
          <Bit geometry={s.box} color="#fff3b0" position={[0, 2.35, 0]} scale={0.35} emissive="#ffd84a" />
          {[-1, 1].map(x => [-1, 1].map(z => <Bit key={`${x}:${z}`} geometry={s.box} color="#49353a" position={[x * 0.174, 2.35, z * 0.174]} scale={[0.038, 0.42, 0.038]} line={false} />))}
          <Bit geometry={s.cylinder} color="#633938" position={[0, 2.55, 0]} scale={[0.29, 0.065, 0.29]} />
          <Bit geometry={s.glint} color="#efac39" position={[0, 2.88, 0]} scale={0.092} line={false} />
          <Bit geometry={s.cone} color="#ff7b8b" position={[0, 2.7, 0]} scale={[0.32, 0.3, 0.32]} />
          <GlowSpot position={[0, 2.3, 0]} color="#ffe2a0" intensity={3} distance={7} halo={1.5} haloAt={[0, 2.35, 0]} />
        </>
      )
    case 'hut':
      return <BeachHut />
    // Legendary finds from digging (config/islandDig): nobody can buy these
    case 'treasure-pile':
      return (
        <>
          {[-0.39, 0.39].map((x) => <Bit key={x} geometry={s.box} color="#daae61" position={[x, 0.35, 0.204]} scale={[0.085, 0.69, 0.036]} line={false} />)}
          {/* An open chest spilling gold, with gems on the heap */}
          <Bit geometry={s.box} color="#8a5a33" position={[0, 0.35, -0.15]} scale={[1.1, 0.7, 0.7]} />
          <Bit geometry={s.box} color="#e6b84a" position={[0, 0.36, 0.21]} scale={[1.12, 0.12, 0.05]} line={false} />
          <Bit geometry={s.box} color="#8a5a33" position={[0, 0.95, -0.55]} rotation={[-1.1, 0, 0]} scale={[1.1, 0.12, 0.7]} />
          {[[0, 0.72, -0.15, 0.42], [-0.45, 0.18, 0.35, 0.32], [0.4, 0.15, 0.4, 0.28], [0.05, 0.12, 0.6, 0.25], [-0.15, 0.25, 0.25, 0.3]].map(([x, y, z, r], i) => (
            <Bit key={i} geometry={s.ball} color="#ffd84a" position={[x, y, z]} scale={[r, r * 0.55, r]} emissive="#7a5a10" />
          ))}
          <Bit geometry={s.cone} color="#ff5c8a" position={[-0.2, 0.92, -0.05]} scale={[0.1, 0.18, 0.1]} emissive="#7a1030" line={false} />
          <Bit geometry={s.cone} color="#62d2f2" position={[0.25, 0.88, -0.2]} scale={[0.09, 0.16, 0.09]} emissive="#105a7a" line={false} />
          {/* The light rides well above the heap: just over the gold it blew the pile out to white,
              so one pile looked molten and its twin dull, depending on which held a pool light */}
          <GlowSpot position={[0, 1.8, 0.4]} color="#ffe08a" intensity={1.5} distance={4} halo={1.5} haloAt={[0, 0.9, 0.25]} />
        </>
      )
    case 'crystal-cluster':
      return <CrystalCluster />

    default:
      return <Bit geometry={s.box} color="#c4b8cc" position={[0, 0.4, 0]} scale={0.8} />
  }
}

/**
 * @param {{ item: string, x: number, z: number, y: number, rotation: number, scale: number, nft?: object }} props.object
 * @param {(nft: { collection: string, tokenId: string }) => void} [props.onShowcase] a tap on an NFT frame
 */
export default function DecorObject({ object, selected = false, onPointerDown, onShowcase }) {
  return (
    <group position={[object.x, object.y, object.z]} rotation-y={object.rotation} scale={object.scale} onPointerDown={onPointerDown}>
      <mesh geometry={contact} material={shadow} position-y={0.018} scale={footprintOf(object.item) ?? 0.6} raycast={skipPicking} />
      {isShowcase(object) ? <ShowcaseFrame nft={object.nft} onOpen={onShowcase && object.nft ? () => onShowcase(object.nft) : null} /> : <Starter id={object.item} />}
      {selected && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.05}>
          <ringGeometry args={[1.05, 1.25, 32]} />
          <meshBasicMaterial color="#d9487a" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}
