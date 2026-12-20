'use client'

/**
 * @file components/island/Fishing.jsx
 * @description Fishing in the scene (config/islandFish.js): `FishWatch` says which fishing spot you
 * stand at on foot (the pier's outer half, the waterfall pool, the swamp), and `FishLine` draws your
 * line and bobber while a cast is out: it flies out from the rod, bobs while you wait, and dips and
 * splashes when a fish bites. Only you see your own line. The cast itself is FishHud's.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fishingSpotAt } from '@/config/islandFish'
import { FALLS, PIER, SWAMP, deckAt, dockAt, fallsPoolY, heightAt } from './terrain'
import { toon } from './toon'

/** In the scene: reports the fishing spot you stand at ('pier', 'pool', 'swamp') or null, a few times a second. */
export function FishWatch({ onNear }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.25) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = fishingSpotAt(visitor.position.x, visitor.position.z)
    if (here !== last.current.here) {
      last.current.here = here
      onNear(here)
    }
  })
  return null
}

// --- Where the bobber lands ---

// How long the bobber flies out (s), how high its arc climbs (m) and how far it lands (m)
const FLY = 0.55
const ARC = 1.6
const REACH = 4.5
// Where the rod's tip is, from the angler's feet: up and ahead (m)
const TIP_UP = 1.55
const TIP_AHEAD = 0.7

/**
 * Where a cast from (x, z), facing `facing`, lands at `spot`: on the water nearest ahead.
 * @returns {{ x: number, y: number, z: number }}
 */
function landing(spot, x, z, facing) {
  const ahead = { x: Math.sin(facing), z: Math.cos(facing) }
  if (spot === 'pool') {
    // Toward the pool's middle, well inside its rim
    const dx = x - FALLS.x
    const dz = z - FALLS.z
    const d = Math.hypot(dx, dz) || 1
    const r = Math.min(2.25 * FALLS.scale, d * 0.45)
    return { x: FALLS.x + (dx / d) * r, y: fallsPoolY(), z: FALLS.z + (dz / d) * r }
  }
  if (spot === 'swamp') {
    return { x: SWAMP.x + (x - SWAMP.x) * 0.4, y: SWAMP.surface, z: SWAMP.z + (z - SWAMP.z) * 0.4 }
  }
  if (spot === 'pier') {
    // Straight ahead if that's open water, else off whichever side of the pier you face more
    const straight = { x: x + ahead.x * REACH, z: z + ahead.z * REACH }
    if (heightAt(straight.x, straight.z) < -0.3 && deckAt(straight.x, straight.z) === null) return { ...straight, y: 0 }
    // Off the pier, or off an upgraded island's dock when that's where you stand
    const deck = dockAt(x, z)?.dock ?? PIER
    const along = { x: deck.end.x - deck.start.x, z: deck.end.z - deck.start.z }
    const length = Math.hypot(along.x, along.z)
    const side = { x: -along.z / length, z: along.x / length }
    const sign = side.x * ahead.x + side.z * ahead.z >= 0 ? 1 : -1
    return { x: x + side.x * sign * REACH, y: 0, z: z + side.z * sign * REACH }
  }
  // In a rowboat: off the side, clear of the oars
  return { x: x + Math.cos(facing) * 3.2, y: 0, z: z - Math.sin(facing) * 3.2 }
}

// --- The line and bobber ---

const bobberTop = new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
const bobberBottom = new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
const ring = new THREE.RingGeometry(0.18, 0.24, 24)
// One line out at a time, so its pieces live here and the frame loop moves them
const splashMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
const lineObject = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: '#f4f1e8', transparent: true, opacity: 0.85 })
)

/**
 * Your line and bobber while a cast is out.
 * @param {{ cast: { spot: string, at: number, biteAt: number, endsAt: number }|null }} props `cast`
 *   is FishHud's cast in progress (times in ms of the page clock), or null
 */
export function FishLine({ cast }) {
  const group = useRef(null)
  const bobber = useRef(null)
  const splash = useRef(null)
  const line = useRef(null)
  const from = useRef({ key: null, land: null })
  const red = useMemo(() => toon('#e2483d'), [])
  const white = useMemo(() => toon('#fbf6ee'), [])

  useFrame(({ scene }) => {
    if (!group.current) return
    const visitor = cast ? scene.getObjectByName('visitor') : null
    group.current.visible = Boolean(cast && visitor)
    if (!cast || !visitor) {
      from.current.key = null
      return
    }
    const facing = visitor.rotation.y
    const tip = new THREE.Vector3(visitor.position.x + Math.sin(facing) * TIP_AHEAD, visitor.position.y + TIP_UP, visitor.position.z + Math.cos(facing) * TIP_AHEAD)
    // Where this cast lands, worked out once when it goes out
    if (from.current.key !== cast.at) {
      from.current = { key: cast.at, land: landing(cast.spot, visitor.position.x, visitor.position.z, facing) }
    }
    const land = from.current.land
    const now = Date.now()
    const flown = Math.min(1, (now - cast.at) / 1000 / FLY)
    const biting = now >= cast.biteAt && now < cast.endsAt
    const t = now / 1000
    let y = land.y + Math.sin(t * 2.2) * 0.025
    if (biting) y = land.y - 0.09 + Math.sin(t * 22) * 0.05
    // Flying out on an arc from the rod's tip to the water
    const x = THREE.MathUtils.lerp(tip.x, land.x, flown)
    const z = THREE.MathUtils.lerp(tip.z, land.z, flown)
    const arcY = flown < 1 ? THREE.MathUtils.lerp(tip.y, land.y, flown) + Math.sin(flown * Math.PI) * ARC : y
    bobber.current.position.set(x, arcY, z)
    // The splash ring grows when it lands and when it bites
    const since = biting ? (now - cast.biteAt) / 1000 : (now - cast.at) / 1000 - FLY
    const showing = flown >= 1 && since >= 0 && since < 0.9
    splash.current.visible = showing
    if (showing) {
      const grow = 0.6 + since * 2.4
      splash.current.position.set(land.x, land.y + 0.01, land.z)
      splash.current.scale.setScalar(grow)
      splashMaterial.opacity = 0.7 * (1 - since / 0.9)
    }
    const points = lineObject.geometry.attributes.position
    points.setXYZ(0, tip.x, tip.y, tip.z)
    points.setXYZ(1, x, arcY + 0.1, z)
    points.needsUpdate = true
  })

  return (
    <group ref={group} visible={false}>
      <group ref={bobber}>
        <mesh geometry={bobberTop} material={red} />
        <mesh geometry={bobberBottom} material={white} />
      </group>
      <mesh ref={splash} geometry={ring} material={splashMaterial} rotation-x={-Math.PI / 2} visible={false} />
      <primitive ref={line} object={lineObject} />
    </group>
  )
}
