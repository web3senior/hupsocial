'use client'

/**
 * @file components/island/Boats.jsx
 * @description Boats on the sea round Hup Island, in the same toon style: a pirate ship, sailboats,
 * a fishing boat and a canoe. Most sail slow loops through the open water past the Reef ring; the
 * fishing boat putters out from the pier's end and back. Every boat bobs and rolls on the
 * waves. Purely scenery: nobody can board them (yet).
 */

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PIER } from './terrain'
import { outline, toon } from './toon'

// --- Shapes, shared by every boat ---

let shapes = null
const boatShapes = () => {
  if (shapes) return shapes
  // The hull: the bottom half of a sphere, stretched long; the deck closes its top
  const hull = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
  const deck = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2)
  const triangle = new THREE.Shape()
  triangle.moveTo(0, 0)
  triangle.lineTo(0, 1)
  triangle.lineTo(0.8, 0)
  triangle.closePath()
  shapes = {
    hull,
    deck,
    mast: new THREE.CylinderGeometry(0.06, 0.08, 1, 8),
    sail: new THREE.ShapeGeometry(triangle),
    square: new THREE.PlaneGeometry(1, 1, 6, 1),
    box: new THREE.BoxGeometry(1, 1, 1),
    flag: new THREE.PlaneGeometry(1, 0.6),
  }
  // A square sail bellies forward a little in the wind
  const position = shapes.square.attributes.position
  for (let i = 0; i < position.count; i++) position.setZ(i, 0.12 * Math.cos(position.getX(i) * Math.PI))
  shapes.square.computeVertexNormals()
  return shapes
}

/** A solid part with its ink outline. */
function Solid({ geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1 }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={toon(color)} castShadow />
      <mesh geometry={geometry} material={outline(color)} />
    </group>
  )
}

/** A thin part seen from both sides (sails, flags), without an outline. */
function Sheet({ geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1 }) {
  return <mesh geometry={geometry} material={toon(color, { side: THREE.DoubleSide })} position={position} rotation={rotation} scale={scale} castShadow />
}

/** A hull `length` long and `width` wide, its bow toward +z. */
function Hull({ length, width, depth, color, deckColor }) {
  const s = boatShapes()
  return (
    <>
      <Solid geometry={s.hull} color={color} scale={[width / 2, depth, length / 2]} />
      <mesh geometry={s.deck} material={toon(deckColor)} position-y={0.01} scale={[width / 2 - 0.02, 1, length / 2 - 0.02]} />
    </>
  )
}

function Sailboat({ hull = '#ffffff', sail = '#fff6ea', stripe = '#ff7b9b' }) {
  const s = boatShapes()
  return (
    <>
      <Hull length={4.4} width={1.6} depth={0.7} color={hull} deckColor="#c9935c" />
      <Solid geometry={s.box} color={stripe} position={[0, 0.06, 0]} scale={[1.62, 0.12, 3.2]} />
      <Solid geometry={s.mast} color="#9a6a3c" position={[0, 2.1, 0.3]} scale={[1, 4.2, 1]} />
      <Sheet geometry={s.sail} color={sail} position={[0, 0.5, 0.25]} rotation={[0, -Math.PI / 2, 0]} scale={[2.6, 3.6, 1]} />
      <Sheet geometry={s.sail} color={stripe} position={[0, 0.5, 0.45]} rotation={[0, Math.PI / 2, 0]} scale={[1.4, 3.2, 1]} />
    </>
  )
}

function PirateShip() {
  const s = boatShapes()
  return (
    <>
      <Hull length={11} width={3.6} depth={1.6} color="#6b4630" deckColor="#9a6a3c" />
      <Solid geometry={s.box} color="#4f3324" position={[0, 0.45, 0]} scale={[3.5, 0.9, 9]} />
      {/* The raised stern cabin, with its gold trim */}
      <Solid geometry={s.box} color="#6b4630" position={[0, 1.3, -3.6]} scale={[3.2, 1.4, 2.6]} />
      <Solid geometry={s.box} color="#e6b84a" position={[0, 2.05, -3.6]} scale={[3.3, 0.12, 2.7]} />
      {[1.8, -1].map((z, i) => (
        <group key={z} position={[0, 0, z]}>
          <Solid geometry={s.mast} color="#4f3324" position={[0, 4.4, 0]} scale={[1.4, 8 - i * 1.4, 1.4]} />
          <Sheet geometry={s.square} color="#f6ead2" position={[0, 4.6 - i * 0.6, 0.15]} scale={[3.4 - i * 0.4, 2.6, 1]} />
          <Sheet geometry={s.square} color="#f6ead2" position={[0, 2.5 - i * 0.4, 0.15]} scale={[3.8 - i * 0.4, 1.8, 1]} />
        </group>
      ))}
      <Sheet geometry={s.flag} color="#1b1b24" position={[0.5, 8.6, 1.8]} scale={1.1} />
      {/* A crow's nest on the main mast */}
      <Solid geometry={s.box} color="#4f3324" position={[0, 7, 1.8]} scale={[0.9, 0.4, 0.9]} />
    </>
  )
}

function FishingBoat() {
  const s = boatShapes()
  return (
    <>
      <Hull length={5.2} width={2} depth={0.9} color="#5f7fd9" deckColor="#f3d9ae" />
      <Solid geometry={s.box} color="#fff6ea" position={[0, 0.75, -0.6]} scale={[1.4, 1.3, 1.6]} />
      <Solid geometry={s.box} color="#ff7b6b" position={[0, 1.5, -0.6]} scale={[1.6, 0.18, 1.9]} />
      <Solid geometry={s.mast} color="#9a6a3c" position={[0, 1.6, 1.3]} scale={[0.8, 3.2, 0.8]} />
      <Sheet geometry={s.flag} color="#ffc46b" position={[0.35, 3, 1.3]} scale={0.6} />
    </>
  )
}

function Canoe() {
  const s = boatShapes()
  return (
    <>
      <Hull length={3.6} width={0.9} depth={0.45} color="#b98a5a" deckColor="#9a6f45" />
      <Solid geometry={s.box} color="#ff9cc2" position={[0, 0.35, 0]} scale={[0.4, 0.5, 0.4]} />
      <Solid geometry={s.mast} color="#9a6f45" position={[0.45, 0.35, 0.2]} rotation={[0.6, 0, 0.5]} scale={[0.5, 1.8, 0.5]} />
    </>
  )
}

const BUILD = { pirate: PirateShip, sailboat: Sailboat, fishing: FishingBoat, canoe: Canoe }

// --- The fleet and how each moves ---

/**
 * Loops round the island at `radius` (radians per second `speed`, negative sails the other way),
 * all clear of the Reef ring (its islands reach about 173 m out); `size` scales the boat up.
 */
const FLEET = [
  { type: 'pirate', radius: 200, speed: 0.012, phase: 0.4, size: 1.7 },
  { type: 'sailboat', radius: 184, speed: -0.024, phase: 1.9, size: 1.8 },
  { type: 'sailboat', radius: 208, speed: 0.017, phase: 3.7, size: 1.8, look: { hull: '#62d2f2', sail: '#ffffff', stripe: '#ffc46b' } },
  { type: 'sailboat', radius: 192, speed: 0.02, phase: 5.2, size: 1.8, look: { hull: '#fff6ea', sail: '#ffe0ec', stripe: '#a98bff' } },
  { type: 'canoe', radius: 180, speed: -0.03, phase: 2.8, size: 1.6 },
  { type: 'fishing', lane: true, phase: 0, size: 1.3 },
]

// The fishing boat's lane: off the pier's end into the open water, angled a little to clear the
// Reef island beyond (about 35 m of open sea that way), and back
const LANE_TURN = -0.3
const laneDir = (() => {
  const angle = Math.atan2(PIER.end.z - PIER.start.z, PIER.end.x - PIER.start.x) + LANE_TURN
  return { x: Math.cos(angle), z: Math.sin(angle) }
})()
const laneStart = { x: PIER.end.x + laneDir.x * 6, z: PIER.end.z + laneDir.z * 6 }
const LANE_LENGTH = 24
const LANE_SPEED = 1.6

/** Where a boat is at time `t`, and which way it faces (its bow is local +z). */
function placeBoat(boat, t, out) {
  if (boat.lane) {
    // Out and back along the lane, easing round at each end
    const trip = (t * LANE_SPEED) / LANE_LENGTH + boat.phase
    const leg = trip % 2
    const along = (leg < 1 ? leg : 2 - leg) * LANE_LENGTH
    const sign = leg < 1 ? 1 : -1
    out.x = laneStart.x + laneDir.x * along
    out.z = laneStart.z + laneDir.z * along
    out.heading = Math.atan2(laneDir.x * sign, laneDir.z * sign)
    return out
  }
  const angle = boat.phase + boat.speed * t
  out.x = Math.cos(angle) * boat.radius
  out.z = Math.sin(angle) * boat.radius
  const direction = Math.sign(boat.speed)
  out.heading = Math.atan2(-Math.sin(angle) * direction, Math.cos(angle) * direction)
  return out
}

function Boat({ boat }) {
  const group = useRef(null)
  const spot = useRef({ x: 0, z: 0, heading: 0 })
  const Build = BUILD[boat.type]
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const { x, z, heading } = placeBoat(boat, t, spot.current)
    const g = group.current
    g.position.set(x, 0.05 + Math.sin(t * 1.3 + boat.phase * 3) * 0.12, z)
    g.rotation.set(Math.sin(t * 0.8 + boat.phase) * 0.03, heading, Math.sin(t * 0.9 + boat.phase * 2) * 0.045)
  })
  return (
    <group ref={group} scale={boat.size}>
      <Build {...boat.look} />
    </group>
  )
}

export default function Boats() {
  return FLEET.map((boat, i) => <Boat key={i} boat={boat} />)
}
