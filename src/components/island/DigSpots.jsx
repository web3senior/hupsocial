'use client'

/**
 * @file components/island/DigSpots.jsx
 * @description Treasure digging in the scene. Today's public dig spots: a gold X in the sand with
 * sparkles turning over it and a soft beam of light while it waits, a dug hole with a heap of sand
 * beside it once someone has dug it. Your private spots on your own islands glow pink, and a hidden
 * chest a treasure map led you to is a big red X with a red beam, and the season's LYX jackpot chest
 * (shown once you hold all four golden jackpot pieces) a giant golden X. The trader's stall stands by the
 * pier, its trader behind the counter. `DigWatch` tells the page which spot you can dig from where
 * you stand, and whether you're at the stall.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { piece } from './modelPieces'
import { DIG_REACH, TRADER, TRADER_REACH } from '@/config/islandDig'
import { heightAt } from './terrain'
import { PALETTE, toon } from './toon'
import { Person } from './Walker'

function makeBeamGeometry() {
  const height = 3
  const geometry = new THREE.CylinderGeometry(0.18, 0.55, height, 16, 6, true).translate(0, height / 2, 0)
  const positions = geometry.attributes.position
  const colors = []
  for (let i = 0; i < positions.count; i++) {
    const fade = (1 - positions.getY(i) / height) ** 2
    colors.push(1, 1, 1, fade)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
  return geometry
}

function makeDugGround() {
  const segments = 14
  const positions = [0, 0.035, 0]
  const colors = new THREE.Color('#34251f').toArray()
  const indices = []
  const layers = [
    [0.42, 0.045, '#493126'],
    [0.75, 0.17, '#936345'],
    [0.86, 0.19, '#dfad74'],
    [1, 0.015, '#ad8056'],
  ]
  layers.forEach(([radius, height, tint], ring) => {
    const color = new THREE.Color(tint)
    for (let i = 0; i < segments; i++) {
      const angle = i * Math.PI * 2 / segments
      const edge = radius * (1 + 0.07 * Math.cos(angle * 3) + 0.05 * Math.sin(angle * 5))
      positions.push(Math.cos(angle) * edge * 0.83, height * (1 + 0.24 * Math.sin(angle * 3)), Math.sin(angle) * edge * 0.64)
      colors.push(color.r, color.g, color.b)
      const current = 1 + ring * segments + i
      const next = 1 + ring * segments + (i + 1) % segments
      if (ring === 0) {
        indices.push(0, next, current)
      } else {
        indices.push(current - segments, next, current, current - segments, next - segments, next)
      }
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function makeCross(length, width) {
  return mergeGeometries([-1, 1].map((side) => new RoundedBoxGeometry(length, 0.09, width, 1, 0.04).rotateY(side * Math.PI / 4)))
}

let shapes = null
const digShapes = () => {
  shapes ??= {
    cross: makeCross(1.56, 0.3),
    edge: makeCross(1.68, 0.42),
    sparkle: new THREE.OctahedronGeometry(0.14, 0),
    hole: makeDugGround(),
    clod: new THREE.IcosahedronGeometry(1, 0),
    beam: makeBeamGeometry(),
    stall: traderStand(),
  }
  return shapes
}

const glow = new THREE.MeshBasicMaterial({ color: '#fff3a6' })
const beam = (color, opacity) => new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
// Soft beams over waiting spots, so treasure can be spotted from across the island
const BEAMS = { public: beam('#ffd84a', 0.13), private: beam('#ff9cc2', 0.18), chest: beam('#ff5c5c', 0.25), jackpot: beam('#ffe066', 0.4) }
const XS = { public: '#ffd645', private: '#ff7bab', chest: '#e0443a', jackpot: '#ffd84a' }

/** A waiting spot: the X, a beam, and three sparkles circling and bobbing over it. */
function Mark({ spot, kind = 'public' }) {
  const s = digShapes()
  const cross = useRef(null)
  const sparkles = useRef(null)
  const big = kind === 'jackpot' ? 2.4 : kind === 'chest' ? 1.5 : 1
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + (spot.i % 97) * 0.7
    const g = sparkles.current
    const pulse = ((1 - Math.cos(t * 2.4)) / 2) ** 2
    const width = 1 + pulse * 0.12
    cross.current.scale.set(width, 1, width)
    g.rotation.y = t * 0.55
    g.children.forEach((child, i) => {
      const rise = THREE.MathUtils.euclideanModulo(t * 0.5 + i / 3, 1)
      child.position.y = 0.12 + rise * 0.95
      child.scale.setScalar(Math.sin(Math.PI * rise) * 0.78)
    })
  })
  return (
    <group scale={big}>
      <mesh geometry={s.beam} material={BEAMS[kind]} renderOrder={2} />
      <group ref={cross} quaternion={spot.tilt}>
        <mesh geometry={s.edge} material={toon('#904521')} position-y={0.036} />
        <mesh geometry={s.cross} material={toon(XS[kind], { emissive: '#aa6917' })} position-y={0.078} />
      </group>
      <group ref={sparkles}>
        {[0, 1, 2].map((i) => {
          const angle = (i / 3) * Math.PI * 2
          return <mesh key={i} geometry={s.sparkle} material={glow} position={[Math.cos(angle) * 0.45, i * 0.12, Math.sin(angle) * 0.45]} />
        })}
      </group>
    </group>
  )
}

/** Follow the local surface, keeping the beam and sparkles vertical. */
function surfaceTilt(x, z) {
  const normal = new THREE.Vector3(
    heightAt(x - 0.5, z) - heightAt(x + 0.5, z),
    1,
    heightAt(x, z - 0.5) - heightAt(x, z + 0.5),
  ).normalize()
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal)
}

function Hole({ spot }) {
  const s = digShapes()
  return (
    <group quaternion={spot.tilt}>
      <group rotation-y={spot.i * 1.3}>
        <mesh geometry={s.hole} material={toon('#ffffff', { vertexColors: true })} />
        <mesh geometry={s.clod} material={toon('#c69462')} position={[0.72, 0.09, 0.14]} scale={[0.34, 0.23, 0.24]} castShadow />
        <mesh geometry={s.clod} material={toon('#deb17b')} position={[0.56, 0.06, 0.39]} scale={[0.2, 0.14, 0.16]} rotation-y={1} />
        <mesh geometry={s.clod} material={toon('#ae8056')} position={[0.88, 0.04, -0.17]} scale={[0.13, 0.09, 0.11]} />
      </group>
    </group>
  )
}

/** A scalloped canvas awning, a planked counter, pearls and stacks of coins. */
function traderStand() {
  const brass = '#ffc04e'
  const wood = PALETTE.woodDark
  const parts = [
    piece('box', wood, [0, 0.53, 0.9], [3, 1.16, 0.8]),
    piece('box', '#6e3929', [0, 1.12, 0.9], [3.3, 0.13, 1]),
    piece('box', '#d08046', [-0.87, 1.3, 0.87], [0.75, 0.26, 0.57]),
    piece('box', wood, [0, 3.2, 1.25], [2, 0.57, 0.12]),
  ]
  for (let i = 0; i < 10; i++) {
    parts.push(piece('box', i % 2 ? PALETTE.wood : '#e5a667', [i * 0.3 - 1.35, 0.58, 1.31], [0.28, 0.93, 0.07]))
    parts.push(piece('ball', i % 3 ? '#ffecd9' : '#9fe5ee', [-1.12 + (i % 4) * 0.16, 1.46 + 0.04 * Math.sin(i), 0.69 + Math.floor(i / 4) * 0.17], 0.102))
    parts.push(piece('rod', i % 2 ? brass : '#e78a19', [0.58 + Math.floor(i / 4) * 0.23, 1.21 + (i % 4) * 0.06, 0.84 + Math.sin(i * 0.7) * 0.09], [0.12, 0.055, 0.12]))
  }
  for (const side of [-1, 1]) {
    for (const z of [-0.2, 1.25]) {
      parts.push(piece('rod', wood, [side * 1.5, 1.4, z], [0.093, 2.92, 0.093]))
      parts.push(piece('rod', brass, [side * 1.5, 2.36, z], [0.11, 0.1, 0.11]))
    }
    parts.push(piece('box', brass, [0, 3.2, 1.33], [0.11, 0.55, 0.055], [0, 0, side * Math.PI / 4]))
    parts.push(piece('box', brass, [side * 0.59, 3.2, 1.33], [0.47, 0.04, 0.055]))
    parts.push(piece('box', wood, [side * 0.75, 2.92, 1.23], [0.09, 0.69, 0.1]))
  }
  for (let i = 0; i < 6; i++) {
    const color = i % 2 ? '#fff2ce' : '#ef5053'
    const x = -1.375 + i * 0.55
    parts.push(piece('box', color, [x, 2.9, 0.55], [0.55, 0.09, 1.9], [0.28, 0, 0]))
    parts.push(piece('ball', color, [x, 2.59, 1.45], [0.28, 0.22, 0.063]))
  }
  return mergeGeometries(parts)
}

/** The trading post: a striped market stall by the pier, with its trader behind the counter. */
function TraderStall() {
  const s = digShapes()
  const turn = useRef(null)
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const y = useMemo(() => heightAt(TRADER.x, TRADER.z), [])
  useFrame(({ clock }) => {
    // The trader looks about, waiting for customers
    if (turn.current) turn.current.rotation.y = Math.sin(clock.elapsedTime * 0.6) * 0.3
  })
  return (
    <group position={[TRADER.x, y, TRADER.z]} rotation-y={TRADER.facing}>
      <mesh geometry={s.stall} material={toon('#ffffff', { vertexColors: true, snow: true })} castShadow receiveShadow />
      <group ref={turn} position={[0, 0, 0.1]}>
        <Person name="Trader Pete" seed="trader" body={body} stride={stride} objectName="trader" />
      </group>
    </group>
  )
}

/**
 * @param {{ spots: object[], privateSpots?: object[], chest?: object|null }} props today's public
 *   spots, your private ones, and your hidden chest
 */
export default function DigSpots({ spots, privateSpots = [], chest = null, jackpot = null }) {
  const placed = useMemo(
    () =>
      [
        ...spots.map((spot) => ({ ...spot, kind: 'public' })),
        ...privateSpots.map((spot) => ({ ...spot, kind: 'private' })),
        ...(chest ? [{ ...chest, kind: 'chest', dug: false }] : []),
        ...(jackpot ? [{ ...jackpot, kind: 'jackpot', dug: false }] : []),
      ].map((spot) => ({ ...spot, y: heightAt(spot.x, spot.z), tilt: surfaceTilt(spot.x, spot.z) })),
    [spots, privateSpots, chest, jackpot],
  )
  return (
    <>
      {placed.map((spot) => (
        <group key={`${spot.kind}${spot.i}`} position={[spot.x, spot.y, spot.z]}>
          {spot.dug ? <Hole spot={spot} /> : <Mark spot={spot} kind={spot.kind} />}
        </group>
      ))}
      <TraderStall />
    </>
  )
}

/**
 * Reports the spot within reach of the walker that you can dig (a public one, one of your private
 * ones, or your chest), and whether you're at the trader's stall; checked five times a second.
 */
export function DigWatch({ spots, privateSpots = [], chest = null, jackpot = null, onNear, onTrader }) {
  const last = useRef({ at: 0, near: undefined, trader: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const { x, z } = visitor.position
    let near = null
    let best = DIG_REACH
    for (const spot of [...spots, ...privateSpots, ...(chest ? [chest] : []), ...(jackpot ? [jackpot] : [])]) {
      if (spot.dug) continue
      const distance = Math.hypot(spot.x - x, spot.z - z)
      if (distance <= best) {
        best = distance
        near = spot.i
      }
    }
    if (near !== last.current.near) {
      last.current.near = near
      onNear(near)
    }
    const trader = Math.hypot(TRADER.x - x, TRADER.z - z) <= TRADER_REACH
    if (trader !== last.current.trader) {
      last.current.trader = trader
      onTrader(trader)
    }
  })
  return null
}
