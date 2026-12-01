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
import { DIG_REACH, TRADER, TRADER_REACH } from '@/config/islandDig'
import { heightAt } from './terrain'
import { PALETTE, outline, toon } from './toon'
import { Person } from './Walker'

let shapes = null
const digShapes = () => {
  shapes ??= {
    bar: new THREE.BoxGeometry(1.5, 0.06, 0.24),
    sparkle: new THREE.OctahedronGeometry(0.14, 0),
    hole: new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2),
    heap: new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    beam: new THREE.CylinderGeometry(0.18, 0.55, 5, 16, 1, true).translate(0, 2.5, 0),
    box: new THREE.BoxGeometry(1, 1, 1),
    post: new THREE.CylinderGeometry(0.08, 0.08, 1, 8),
  }
  return shapes
}

const glow = new THREE.MeshBasicMaterial({ color: '#fff3a6' })
const beam = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
// Soft beams over waiting spots, so treasure can be spotted from across the island
const BEAMS = { public: beam('#ffd84a', 0.13), private: beam('#ff9cc2', 0.18), chest: beam('#ff5c5c', 0.25), jackpot: beam('#ffe066', 0.4) }
const XS = { public: '#e6b84a', private: '#ff7bab', chest: '#e0443a', jackpot: '#ffd84a' }

/** A waiting spot: the X, a beam, and three sparkles circling and bobbing over it. */
function Mark({ spot, kind = 'public' }) {
  const s = digShapes()
  const sparkles = useRef(null)
  const big = kind === 'jackpot' ? 2.4 : kind === 'chest' ? 1.5 : 1
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + (spot.i % 97) * 0.7
    const g = sparkles.current
    g.rotation.y = t * 1.4
    g.position.y = 0.55 + Math.sin(t * 2.2) * 0.12
    g.children.forEach((child, i) => child.scale.setScalar(0.7 + 0.35 * Math.sin(t * 4 + i * 2.1)))
  })
  return (
    <group scale={big}>
      <mesh geometry={s.beam} material={BEAMS[kind]} renderOrder={2} />
      {[Math.PI / 4, -Math.PI / 4].map((turn) => (
        <group key={turn} rotation-y={turn} position-y={0.03}>
          <mesh geometry={s.bar} material={toon(XS[kind], { emissive: '#5a3a10' })} />
          <mesh geometry={s.bar} material={outline(XS[kind])} />
        </group>
      ))}
      <group ref={sparkles}>
        {[0, 1, 2].map((i) => {
          const angle = (i / 3) * Math.PI * 2
          return <mesh key={i} geometry={s.sparkle} material={glow} position={[Math.cos(angle) * 0.45, i * 0.12, Math.sin(angle) * 0.45]} />
        })}
      </group>
    </group>
  )
}

/** A dug spot: a dark hole with the sand heaped up beside it. */
function Hole() {
  const s = digShapes()
  return (
    <>
      <mesh geometry={s.hole} material={toon('#a8814d')} position-y={0.02} />
      <group position={[0.75, 0, 0.1]} scale={[1, 0.55, 1]}>
        <mesh geometry={s.heap} material={toon('#e8cc8f')} castShadow />
        <mesh geometry={s.heap} material={outline('#e8cc8f')} />
      </group>
    </>
  )
}

/** A solid part with its outline, for the stall. */
function Part({ geometry, color, position, rotation, scale }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={toon(color)} castShadow receiveShadow />
      <mesh geometry={geometry} material={outline(color)} />
    </group>
  )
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
      {/* Counter, with a crate of shells and a little heap of gold on it */}
      <Part geometry={s.box} color={PALETTE.wood} position={[0, 0.55, 0.9]} scale={[3, 1.1, 0.8]} />
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 1.13, 0.9]} scale={[3.2, 0.08, 0.95]} />
      <Part geometry={s.box} color="#f3d9ae" position={[-0.9, 1.35, 0.9]} scale={[0.6, 0.35, 0.5]} />
      <Part geometry={s.box} color="#ffd84a" position={[0.8, 1.27, 0.9]} scale={[0.5, 0.2, 0.4]} />
      {/* Posts and a striped awning */}
      {[[-1.5, -0.2], [1.5, -0.2], [-1.5, 1.25], [1.5, 1.25]].map(([x, z]) => (
        <Part key={`${x}${z}`} geometry={s.post} color={PALETTE.woodDark} position={[x, 1.4, z]} scale={[1, 2.8, 1]} />
      ))}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Part key={i} geometry={s.box} color={i % 2 ? '#fff6ea' : '#ff7b9b'} position={[-1.375 + i * 0.55, 2.9, 0.55]} rotation={[0.28, 0, 0]} scale={[0.55, 0.08, 1.9]} />
      ))}
      <Part geometry={s.box} color="#4f3324" position={[0, 3.35, 1.25]} scale={[2, 0.5, 0.08]} />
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
      ].map((spot) => ({ ...spot, y: heightAt(spot.x, spot.z) })),
    [spots, privateSpots, chest, jackpot],
  )
  return (
    <>
      {placed.map((spot) => (
        <group key={`${spot.kind}${spot.i}`} position={[spot.x, spot.y, spot.z]} rotation-y={spot.i * 1.3}>
          {spot.dug ? <Hole /> : <Mark spot={spot} kind={spot.kind} />}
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
    if (clock.elapsedTime - last.current.at < 0.2) return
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
