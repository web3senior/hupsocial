'use client'

/**
 * @file components/island/PirateShip.jsx
 * @description A pirate ship prowling the open sea round Hup Island, out past the Reef ring where
 * nobody can wade: charcoal sails with a skull on the main sail, a Jolly Roger flying from the
 * masthead, cannons run out both sides and a treasure chest on deck. It sails one slow loop,
 * easing to a stop every so often as if to take a long look. Its crew get on with ship's work:
 * two deckhands pace the deck and stop at the rail to stare at the island, one swabs the deck,
 * one keeps watch from the crow's nest. The captain, with tricorn, beard, hook and peg leg,
 * stands on the quarterdeck. He sweeps his spyglass across the island, points out something that
 * caught his eye, then raises the glass again. Come close to the ship and he turns the glass on
 * you, and its lens catches the sun. A tease of raids to come: nobody can board or fight it yet.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Hull, Sheet, Solid, boatShapes } from './Boats'
import { gradientMap, toon } from './toon'

// --- Where it sails ---

/**
 * Its loop round the island: out past the Reef ring (its shores end about 166 m out) and inside
 * Skull Cove, the pirates' island (its near shore about 240 m out), so it's seen from the beaches.
 */
const RADIUS = 205
// Radians a second on average: one loop in about 13 minutes
const SPEED = 0.008
const PHASE = 2.6
const SIZE = 1.8
/** Every so many seconds it slows to a stop, then gathers way again. */
const PAUSE_EVERY = 70
/** Beyond this from the camera (metres) the crew are too small to matter and aren't drawn. */
const CREW_FAR = 180
/** Within this of the camera (metres) the captain turns his spyglass on you. */
const NEAR = 90

/**
 * How far along its loop the ship has come by time t. Its speed runs 1 - cos, so the ship drifts
 * to a stop once every PAUSE_EVERY seconds and sails at twice its average in between.
 */
const prowl = (t) => t - (PAUSE_EVERY / (Math.PI * 2)) * Math.sin((t * Math.PI * 2) / PAUSE_EVERY)

/** Where on its loop the ship is at time t: its angle round the island and its spot on the water. */
const shipAt = (t) => {
  const angle = PHASE + SPEED * prowl(t)
  return { angle, x: Math.cos(angle) * RADIUS, z: Math.sin(angle) * RADIUS }
}

// --- The ship's layout, in its own units (bow toward +z) ---

const DECK = 0.93
const QUARTER = 2.11
const NEST_FLOOR = 6.83
const MAIN_Z = 1.8
const MIZZEN_Z = -1
/**
 * The ship always sails anticlockwise, so the island lies off its port side (local -x): the way
 * a pirate faces to look at it.
 */
const ISLAND_SIDE = -Math.PI / 2

const HULL = '#6b4630'
const HULL_DARK = '#4f3324'
const PLANKS = '#a8754a'
const WOOD = '#9a6a3c'
const GOLD = '#e6b84a'
const SAIL = '#4a4452'
const FLAG = '#1b1b24'
const BONE = '#fff6ea'
const IRON = '#2a2a33'

// --- Small helpers ---

/** A small seeded random stream (mulberry32), returning 0–1. */
const seeded = (seed) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The shortest turn from angle a to angle b. */
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Moves a rotation axis part of the way toward a target, for poses that blend. */
const ease = (rotation, axis, target, amount) => {
  rotation[axis] += (target - rotation[axis]) * Math.min(1, amount)
}

// --- Shapes and materials, shared by everything aboard ---

let shapes = null
const pirateShapes = () => {
  if (shapes) return shapes
  shapes = {
    ball: new THREE.SphereGeometry(1, 16, 12),
    dome: new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    rod: new THREE.CylinderGeometry(1, 1, 1, 12),
    taper: new THREE.CylinderGeometry(0.6, 1, 1, 10),
    // A triangular plate, one corner forward: the brim of a tricorn
    tricorn: new THREE.CylinderGeometry(1, 1, 1, 3),
    hook: new THREE.TorusGeometry(1, 0.28, 6, 14, Math.PI * 1.35),
    ring: new THREE.TorusGeometry(1, 0.07, 6, 24),
  }
  return shapes
}

/** A skull and crossbones in the bone colour, its face cut in the background colour. */
function drawJollyRoger(ctx, cx, cy, size, background) {
  ctx.fillStyle = BONE
  ctx.strokeStyle = BONE
  ctx.lineCap = 'round'
  ctx.lineWidth = size * 0.2
  for (const sign of [1, -1]) {
    const x0 = cx - size * 0.95 * sign
    const y0 = cy - size * 0.15
    const x1 = cx + size * 0.95 * sign
    const y1 = cy + size * 1.15
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
    // The knobbly ends of each bone
    const across = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2
    for (const [x, y] of [[x0, y0], [x1, y1]]) {
      for (const side of [1, -1]) {
        ctx.beginPath()
        ctx.arc(x + Math.cos(across) * size * 0.11 * side, y + Math.sin(across) * size * 0.11 * side, size * 0.13, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  ctx.beginPath()
  ctx.arc(cx, cy, size * 0.62, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(cx - size * 0.36, cy + size * 0.3, size * 0.72, size * 0.42, size * 0.12)
  ctx.fill()
  ctx.fillStyle = background
  for (const side of [1, -1]) {
    ctx.beginPath()
    ctx.arc(cx + size * 0.24 * side, cy + size * 0.05, size * 0.16, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.beginPath()
  ctx.moveTo(cx, cy + size * 0.22)
  ctx.lineTo(cx - size * 0.08, cy + size * 0.36)
  ctx.lineTo(cx + size * 0.08, cy + size * 0.36)
  ctx.closePath()
  ctx.fill()
  for (const k of [-1, 0, 1]) ctx.fillRect(cx + k * size * 0.17 - size * 0.025, cy + size * 0.5, size * 0.05, size * 0.2)
}

let roger = null
/** The flag and the main sail, each a Jolly Roger painted once on a canvas. */
export const rogerMaterials = () => {
  if (roger) return roger
  const paint = (width, height, background, size) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = background
    ctx.fillRect(0, 0, width, height)
    drawJollyRoger(ctx, width / 2, height * 0.44, size, background)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    return new THREE.MeshToonMaterial({ map: texture, gradientMap: gradientMap(), side: THREE.DoubleSide })
  }
  roger = { flag: paint(160, 100, FLAG, 26), sail: paint(320, 200, SAIL, 52) }
  return roger
}

let glint = null
/** A soft four-pointed sparkle: the sun off the captain's spyglass lens. */
const glintMaterial = () => {
  if (glint) return glint
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  halo.addColorStop(0, 'rgba(255, 255, 255, 1)')
  halo.addColorStop(0.18, 'rgba(255, 246, 210, 0.9)')
  halo.addColorStop(1, 'rgba(255, 220, 150, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, 64, 64)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fillRect(2, 31, 60, 2)
  ctx.fillRect(31, 2, 2, 60)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  // Fog off, so the flash cuts through the sea haze from far away
  glint = new THREE.SpriteMaterial({ map: texture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 })
  return glint
}

/** A small part with no outline: eyes, buckles, badges, stripes. */
function Bit({ geometry, color, material, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1 }) {
  return <mesh geometry={geometry} material={material || toon(color)} position={position} rotation={rotation} scale={scale} />
}

// --- The pirates ---

/** A figure's proportions, in its own units: about one tall, standing on y = 0 and facing +z. */
const HIP = 0.36
const SHOULDER = 0.38
const NECK = 0.47

const CAPTAIN = {
  size: 1.15,
  skin: '#f2c29b',
  coat: '#3d8fd9',
  shirt: '#fff6ea',
  trim: GOLD,
  skirt: true,
  trousers: '#232027',
  boots: '#1b1b24',
  buckles: true,
  beard: '#b0602e',
  beardSize: 'big',
  hat: 'tricorn',
  hatColor: '#1b1b24',
  squint: true,
  peg: true,
  hook: true,
  glass: true,
}

export const CREW = {
  bosun: { skin: '#d9a07a', coat: '#e94e5b', shirt: '#e94e5b', trousers: '#e8dcc0', boots: '#3a2a20', beard: '#3a2a20', beardSize: 'big', hat: 'bandana', bandana: '#2f3a4f', patch: true },
  gunner: { skin: '#8d5a3b', coat: '#5a3420', shirt: '#fff6ea', trousers: '#2f3a4f', boots: '#1b1b24', hat: 'bandana', bandana: '#e94e5b', earring: true },
  swabber: { skin: '#ffe0c7', coat: '#fff6ea', shirt: '#fff6ea', stripes: '#e94e5b', trousers: '#4f7ad1', boots: '#3a2a20', beard: '#c98b4a', beardSize: 'small', hat: 'bandana', bandana: '#ffc46b', earring: true },
  lookout: { size: 0.85, skin: '#e8b48e', coat: '#2f3a4f', shirt: '#fff6ea', trousers: '#232027', boots: '#1b1b24', beard: '#1f1a1c', beardSize: 'small', hat: 'bandana', bandana: '#ff9cc2' },
}

/** A sailor's stripes round the belly: [height, half-width, half-depth]. */
const STRIPES = [
  [0.12, 0.223, 0.195],
  [0.26, 0.237, 0.208],
  [0.38, 0.193, 0.169],
]

/**
 * One pirate, toon built. `rig` (a ref) is filled with the joints to animate: root, torso, head,
 * legL / legR (hips), armL / armR (shoulders) and, for the captain, glass and glint. The figure's
 * left is +x. Anything passed as children is carried in the root (a mop, say).
 */
export function Pirate({ look, rig, children }) {
  const s = pirateShapes()
  const box = boatShapes().box
  const hold = (key) => (node) => {
    rig.current[key] = node
  }
  return (
    <group ref={hold('root')} scale={look.size ?? 1}>
      {[1, -1].map((side) => (
        <group key={side} ref={hold(side > 0 ? 'legL' : 'legR')} position={[0.09 * side, HIP, 0]}>
          {look.peg && side < 0 ? (
            <>
              <Solid geometry={s.rod} color={look.trousers} position={[0, -0.08, 0]} scale={[0.08, 0.16, 0.08]} />
              <Solid geometry={s.taper} color={WOOD} position={[0, -0.26, 0]} rotation={[Math.PI, 0, 0]} scale={[0.035, 0.2, 0.035]} />
            </>
          ) : (
            <>
              <Solid geometry={s.rod} color={look.trousers} position={[0, -0.13, 0]} scale={[0.08, 0.26, 0.08]} />
              <Solid geometry={box} color={look.boots} position={[0, -0.305, 0.03]} scale={[0.13, 0.11, 0.21]} />
              {look.buckles && <Bit geometry={box} color={GOLD} position={[0, -0.29, 0.14]} scale={[0.05, 0.04, 0.02]} />}
            </>
          )}
        </group>
      ))}

      <group ref={hold('torso')} position-y={HIP}>
        <Solid geometry={s.ball} color={look.coat} position={[0, 0.22, 0]} scale={[0.24, 0.27, 0.21]} />
        {look.shirt !== look.coat && <Solid geometry={s.ball} color={look.shirt} position={[0, 0.27, 0.155]} scale={[0.13, 0.2, 0.08]} />}
        {look.stripes &&
          STRIPES.map(([y, width, depth]) => (
            <Bit key={y} geometry={s.ring} color={look.stripes} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[width, depth, 0.22]} />
          ))}
        {look.trim && [1, -1].map((side) => <Bit key={side} geometry={box} color={look.trim} position={[0.13 * side, 0.24, 0.165]} scale={[0.03, 0.34, 0.03]} />)}
        {look.skirt && <Solid geometry={s.taper} color={look.coat} position={[0, -0.03, 0]} scale={[0.24, 0.18, 0.21]} />}
        <Solid geometry={s.rod} color="#2a2026" position={[0, 0.08, 0]} scale={[0.215, 0.07, 0.19]} />
        <Bit geometry={box} color={GOLD} position={[0, 0.08, 0.19]} scale={[0.1, 0.08, 0.03]} />
        <Bit geometry={box} color="#2a2026" position={[0, 0.08, 0.19]} scale={[0.05, 0.04, 0.035]} />

        {[1, -1].map((side) => (
          <group key={side} ref={hold(side > 0 ? 'armL' : 'armR')} position={[0.21 * side, SHOULDER, 0]}>
            <Solid geometry={s.rod} color={look.coat} position={[0, -0.13, 0]} scale={[0.06, 0.26, 0.06]} />
            {look.trim && <Bit geometry={s.rod} color={look.trim} position={[0, -0.245, 0]} scale={[0.066, 0.04, 0.066]} />}
            {look.hook && side < 0 ? (
              <>
                <Bit geometry={s.rod} color="#c4c8d0" position={[0, -0.29, 0]} scale={[0.022, 0.06, 0.022]} />
                <Solid geometry={s.hook} color="#c4c8d0" position={[0, -0.36, 0]} rotation={[0, Math.PI / 2, 0]} scale={0.055} />
              </>
            ) : (
              <Solid geometry={s.ball} color={look.skin} position={[0, -0.3, 0]} scale={0.055} />
            )}
          </group>
        ))}

        <group ref={hold('head')} position-y={NECK}>
          <Solid geometry={s.ball} color={look.skin} position={[0, 0.15, 0]} scale={0.17} />
          {[1, -1].map((side) => <Bit key={side} geometry={s.ball} color={look.skin} position={[0.165 * side, 0.15, 0]} scale={0.04} />)}
          <Solid geometry={s.ball} color={look.skin} position={[0, 0.13, 0.17]} scale={0.042} />

          {/* Eyes: a happy squint, two dots, or one dot and a patch */}
          {[1, -1].map((side) =>
            look.patch && side < 0 ? (
              <Bit key={side} geometry={s.ball} color="#1b1b24" position={[-0.065, 0.19, 0.15]} scale={[0.05, 0.045, 0.02]} />
            ) : (
              <Bit key={side} geometry={s.ball} color="#1b1b24" position={[0.065 * side, 0.19, 0.152]} scale={look.squint ? [0.03, 0.012, 0.012] : [0.022, 0.026, 0.012]} />
            ),
          )}
          {look.patch && (
            <group position={[0, 0.2, 0]} rotation-z={0.4}>
              <Bit geometry={s.ring} color="#1b1b24" rotation={[Math.PI / 2, 0, 0]} scale={0.172} />
            </group>
          )}

          {look.beardSize === 'big' && (
            <>
              <Solid geometry={s.ball} color={look.beard} position={[0, 0.03, 0.07]} scale={[0.2, 0.17, 0.15]} />
              {[1, -1].map((side) => (
                <Bit key={side} geometry={s.ball} color={look.beard} position={[0.05 * side, 0.1, 0.18]} rotation={[0, 0, -0.35 * side]} scale={[0.06, 0.022, 0.028]} />
              ))}
              <Bit geometry={s.ball} color="#ff8fa8" position={[0, 0.065, 0.215]} scale={[0.035, 0.02, 0.01]} />
            </>
          )}
          {look.beardSize === 'small' && <Solid geometry={s.ball} color={look.beard} position={[0, 0.06, 0.04]} scale={[0.165, 0.1, 0.13]} />}

          {look.hat === 'tricorn' && (
            <group rotation-x={-0.12}>
              <Bit geometry={s.tricorn} color={GOLD} position={[0, 0.29, 0]} scale={[0.285, 0.03, 0.285]} />
              <Solid geometry={s.tricorn} color={look.hatColor} position={[0, 0.3, 0]} scale={[0.27, 0.045, 0.27]} />
              <Solid geometry={s.dome} color={look.hatColor} position={[0, 0.31, 0]} scale={[0.16, 0.15, 0.16]} />
              <Bit geometry={s.ball} color={BONE} position={[0, 0.37, 0.15]} scale={[0.035, 0.035, 0.012]} />
            </group>
          )}
          {look.hat === 'bandana' && (
            <group position={[0, 0.15, 0]} rotation-x={-0.2}>
              <Solid geometry={s.dome} color={look.bandana} position={[0, 0.02, 0]} scale={[0.178, 0.15, 0.178]} />
              <Bit geometry={s.ball} color={look.bandana} position={[0, 0.05, -0.18]} scale={0.04} />
              {[1, -1].map((side) => (
                <Bit key={side} geometry={box} color={look.bandana} position={[0.025 * side, -0.02, -0.185]} rotation={[0, 0, 0.3 * side]} scale={[0.03, 0.09, 0.015]} />
              ))}
            </group>
          )}
          {look.earring && <Bit geometry={s.ring} color={GOLD} position={[0.17, 0.1, 0]} rotation={[0, Math.PI / 2, 0]} scale={0.025} />}

          {/* The captain's spyglass, held to his left eye */}
          {look.glass && (
            <group ref={hold('glass')} position={[0.065, 0.19, 0.16]}>
              <Solid geometry={s.rod} color="#d9a64a" position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]} scale={[0.03, 0.24, 0.03]} />
              <Solid geometry={s.rod} color="#b8843a" position={[0, 0, 0.31]} rotation={[Math.PI / 2, 0, 0]} scale={[0.042, 0.16, 0.042]} />
              <Bit geometry={s.rod} color={GOLD} position={[0, 0, 0.235]} rotation={[Math.PI / 2, 0, 0]} scale={[0.046, 0.025, 0.046]} />
              <Bit geometry={s.ball} color="#cfefff" position={[0, 0, 0.39]} scale={[0.034, 0.034, 0.01]} />
              <sprite ref={hold('glint')} material={glintMaterial()} position={[0, 0, 0.42]} scale={1.45} visible={false} />
            </group>
          )}
        </group>
      </group>
      {children}
    </group>
  )
}

// --- What each of them does ---

const CAPTAIN_CYCLE = 18
/** Arm poses, [x, z] rotations of each shoulder (left is +x, so a positive z swings it out). */
const CAPTAIN_POSES = {
  glass: { armL: [-2.35, -0.45], armR: [0.05, -0.5] },
  point: { armL: [0.05, 0.5], armR: [-1.45, 0.15] },
  rest: { armL: [0.05, 0.5], armR: [0.05, -0.5] },
}
// Where his eye is above the quarterdeck, in ship units
const CAPTAIN_EYE = (HIP + NECK + 0.19) * CAPTAIN.size
const ISLAND_HEART = new THREE.Vector3(0, 4, 0)

/**
 * The captain on the quarterdeck. Most of his time goes on the spyglass, swept slowly across the
 * island; now and then he lowers it to point his hook at something, then rests, hands on hips.
 * When the camera comes near he turns the glass on it.
 */
function Captain() {
  const rig = useRef({})
  const state = useRef({ facing: ISLAND_SIDE, glass: 1 })
  const scratch = useMemo(() => ({ aim: new THREE.Vector3(), ship: new THREE.Vector3(), lens: new THREE.Vector3(), forward: new THREE.Vector3(), toCamera: new THREE.Vector3() }), [])

  useFrame(({ camera, clock }, delta) => {
    const r = rig.current
    const ship = r.root?.parent
    if (!ship || !r.glass || !r.glint) return
    const t = clock.elapsedTime
    const dt = Math.min(delta, 0.1)
    const s = state.current
    const { aim, lens, forward, toCamera } = scratch

    const near = camera.position.distanceTo(ship.getWorldPosition(scratch.ship)) < NEAR
    const cycle = t % CAPTAIN_CYCLE
    const mode = near ? 'glass' : cycle < 10 ? 'glass' : cycle < 13.5 ? 'point' : 'rest'

    // Turn to what he's watching, worked out in the ship's own frame
    r.root.position.set(0, QUARTER, -3.55)
    ship.worldToLocal(aim.copy(near ? camera.position : ISLAND_HEART))
    const dx = aim.x - r.root.position.x
    const dz = aim.z - r.root.position.z
    let yaw = Math.atan2(dx, dz)
    if (!near && mode === 'glass') yaw += Math.sin(t * 0.35) * 0.45
    s.facing += turnBetween(s.facing, yaw) * Math.min(1, dt * (near ? 3 : 1.4))
    r.root.rotation.y = s.facing
    const pitch = clamp(Math.atan2(aim.y - (QUARTER + CAPTAIN_EYE), Math.hypot(dx, dz)), -0.5, 0.7)
    ease(r.head.rotation, 'x', mode === 'rest' ? 0 : -pitch, dt * 3)

    const pose = CAPTAIN_POSES[mode]
    ease(r.armL.rotation, 'x', pose.armL[0], dt * 4)
    ease(r.armL.rotation, 'z', pose.armL[1], dt * 4)
    ease(r.armR.rotation, 'x', pose.armR[0], dt * 4)
    ease(r.armR.rotation, 'z', pose.armR[1], dt * 4)
    r.torso.rotation.z = Math.sin(t * 1.1) * 0.03
    ease(r.torso.rotation, 'x', mode === 'point' ? 0.08 : 0, dt * 3)

    // The glass comes out of his coat and goes back in
    s.glass += ((mode === 'glass' ? 1 : 0) - s.glass) * Math.min(1, dt * 4)
    r.glass.visible = s.glass > 0.02
    r.glass.scale.setScalar(Math.max(0.001, s.glass))

    // Its lens flashes when it points straight at the camera
    r.glass.getWorldPosition(lens)
    forward.set(0, 0, 1).transformDirection(r.glass.matrixWorld)
    toCamera.copy(camera.position).sub(lens).normalize()
    const shine = smooth(0.97, 0.995, forward.dot(toCamera)) * s.glass
    r.glint.visible = shine > 0.01
    r.glint.material.opacity = shine * (0.75 + 0.25 * Math.sin(t * 11))
  })

  return <Pirate look={CAPTAIN} rig={rig} />
}

const WALK = 0.5

/**
 * A deckhand pacing a lane along the deck: walks to one end, turns, stops at the rail a while to
 * stare at the island, then walks back.
 */
function Deckhand({ look, x, from, to, seed }) {
  const rig = useRef({})
  const state = useRef(null)

  useFrame((_, delta) => {
    const r = rig.current
    if (!r.root) return
    const dt = Math.min(delta, 0.1)
    if (!state.current) {
      const random = seeded(seed)
      const dir = random() < 0.5 ? 1 : -1
      state.current = { random, dir, z: from + random() * (to - from), wait: random() * 3, facing: dir > 0 ? 0 : Math.PI, step: 0, stride: 0 }
    }
    const s = state.current
    let moving = false
    if (s.wait > 0) {
      s.wait -= dt
      s.facing += turnBetween(s.facing, ISLAND_SIDE) * Math.min(1, dt * 2.5)
    } else {
      const turn = turnBetween(s.facing, s.dir > 0 ? 0 : Math.PI)
      s.facing += turn * Math.min(1, dt * 4)
      // Turn first, then walk
      if (Math.abs(turn) < 0.35) {
        moving = true
        s.z += s.dir * WALK * dt
        if (s.z > to || s.z < from) {
          s.z = clamp(s.z, from, to)
          s.dir = -s.dir
          s.wait = 1.5 + s.random() * 4
        }
      }
    }
    s.stride += ((moving ? 1 : 0) - s.stride) * Math.min(1, dt * 6)
    if (moving) s.step += dt * 8
    const swing = Math.sin(s.step) * s.stride

    r.root.position.set(x, DECK, s.z)
    r.root.rotation.y = s.facing
    r.torso.position.y = HIP + Math.abs(Math.cos(s.step)) * 0.025 * s.stride
    r.legL.rotation.x = swing * 0.55
    r.legR.rotation.x = -swing * 0.55
    r.armL.rotation.set(-swing * 0.45, 0, 0.1)
    r.armR.rotation.set(swing * 0.45, 0, -0.1)
  })

  return <Pirate look={look} rig={rig} />
}

/** A deckhand swabbing the foredeck, bent over a mop, scrubbing side to side as he shuffles along. */
function Swabber() {
  const rig = useRef({})
  const s = pirateShapes()

  useFrame(({ clock }) => {
    const r = rig.current
    if (!r.root) return
    const t = clock.elapsedTime
    r.root.position.set(Math.sin(t * 0.18) * 0.4, DECK, 3.35)
    r.root.rotation.y = Math.sin(t * 2.4) * 0.4
    r.torso.rotation.x = 0.32
    r.head.rotation.x = -0.25
    r.armL.rotation.set(-0.95, 0, -0.25)
    r.armR.rotation.set(-0.95, 0, 0.25)
    r.legL.rotation.x = -0.15
    r.legR.rotation.x = 0.2
  })

  return (
    <Pirate look={CREW.swabber} rig={rig}>
      <Solid geometry={s.rod} color={WOOD} position={[0, 0.28, 0.545]} rotation={[-0.886, 0, 0]} scale={[0.018, 0.85, 0.018]} />
      <Solid geometry={s.ball} color="#d8d0c0" position={[0, 0.04, 0.86]} scale={[0.14, 0.05, 0.1]} />
    </Pirate>
  )
}

/** The lookout in the crow's nest, turning to scan the sea, a hand to his brow now and then. */
function Lookout() {
  const rig = useRef({})
  const shade = useRef(0)

  useFrame(({ clock }, delta) => {
    const r = rig.current
    if (!r.root) return
    const t = clock.elapsedTime
    shade.current += ((Math.sin(t * 0.5) > 0.2 ? 1 : 0) - shade.current) * Math.min(1, Math.min(delta, 0.1) * 4)
    const brow = shade.current
    r.root.position.set(0.24, NEST_FLOOR, MAIN_Z)
    r.root.rotation.y = ISLAND_SIDE + Math.sin(t * 0.22) * 1.3
    r.head.rotation.x = -0.05
    r.armL.rotation.set(-0.6, 0, 0.15)
    r.armR.rotation.set(0.05 - 2.7 * brow, 0, -0.15 + 0.5 * brow)
  })

  return <Pirate look={CREW.lookout} rig={rig} />
}

// --- The ship ---

/** The Jolly Roger at the masthead, rippling as it streams aft. */
function Flag() {
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 0.62, 10, 2), [])
  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const position = geometry.attributes.position
    for (let i = 0; i < position.count; i++) {
      // Still at the mast, rippling more toward the fly
      const along = position.getX(i) + 0.5
      position.setZ(i, Math.sin(along * 5 - t * 6) * 0.1 * along)
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
  })

  return (
    <group position={[0, 8.05, MAIN_Z]} rotation-y={Math.PI / 2}>
      <mesh geometry={geometry} material={rogerMaterials().flag} position-x={0.65} scale={1.3} castShadow />
    </group>
  )
}

export function Ship() {
  const b = boatShapes()
  const s = pirateShapes()
  const sternLight = toon('#ffd27a', { emissive: '#ffb347' })
  return (
    <>
      <Hull length={11} width={3.6} depth={1.6} color={HULL} deckColor={WOOD} />
      <Solid geometry={b.box} color={HULL_DARK} position={[0, 0.45, 0]} scale={[3.5, 0.9, 9]} />
      <Bit geometry={b.box} color={PLANKS} position={[0, 0.91, 0]} scale={[3.3, 0.04, 8.6]} />
      {[1, -1].map((side) => (
        <group key={side}>
          <Solid geometry={b.box} color={HULL} position={[1.7 * side, 1.08, 1.05]} scale={[0.1, 0.32, 6.6]} />
          <Bit geometry={b.box} color={GOLD} position={[1.7 * side, 1.26, 1.05]} scale={[0.12, 0.04, 6.6]} />
          {/* Cannons run out through their gun ports */}
          {[-0.4, 1, 2.8].map((z) => (
            <group key={z}>
              <Bit geometry={b.box} color="#2a2026" position={[1.76 * side, 0.62, z]} scale={[0.04, 0.34, 0.4]} />
              <Solid geometry={s.rod} color={IRON} position={[1.95 * side, 0.62, z]} rotation={[0, 0, Math.PI / 2]} scale={[0.13, 0.7, 0.13]} />
            </group>
          ))}
        </group>
      ))}

      {/* The stern cabin, its lit windows, and the quarterdeck on top with its rail and wheel */}
      <Solid geometry={b.box} color={HULL} position={[0, 1.3, -3.6]} scale={[3.2, 1.4, 2.6]} />
      <Solid geometry={b.box} color={GOLD} position={[0, 2.05, -3.6]} scale={[3.3, 0.12, 2.7]} />
      {[-0.9, -0.3, 0.3, 0.9].map((x) => <Bit key={x} geometry={b.box} material={sternLight} position={[x, 1.35, -4.91]} scale={[0.36, 0.34, 0.04]} />)}
      <Solid geometry={b.box} color={HULL} position={[0, 2.24, -2.36]} scale={[3.2, 0.25, 0.08]} />
      <Solid geometry={b.box} color={HULL} position={[0, 2.24, -4.86]} scale={[3.2, 0.25, 0.08]} />
      {[1, -1].map((side) => <Solid key={side} geometry={b.box} color={HULL} position={[1.58 * side, 2.24, -3.6]} scale={[0.08, 0.25, 2.6]} />)}
      <group position={[0, 2.55, -2.6]}>
        <Solid geometry={b.box} color={WOOD} position={[0, -0.22, 0]} scale={[0.1, 0.44, 0.1]} />
        <Solid geometry={s.ring} color={WOOD} scale={0.32} />
        {[0, 1, 2, 3].map((k) => <Bit key={k} geometry={b.box} color={WOOD} rotation={[0, 0, (k * Math.PI) / 4]} scale={[0.72, 0.04, 0.04]} />)}
      </group>

      {/* Masts, yards and charcoal sails; a skull on the main topsail */}
      <Solid geometry={b.mast} color={HULL_DARK} position={[0, 4.4, MAIN_Z]} scale={[1.4, 8, 1.4]} />
      <Solid geometry={b.mast} color={HULL_DARK} position={[0, 4.1, MIZZEN_Z]} scale={[1.3, 6.4, 1.3]} />
      {[
        [6.6, MAIN_Z, 3.8],
        [4.45, MAIN_Z, 4.1],
        [5.8, MIZZEN_Z, 3.1],
        [3.95, MIZZEN_Z, 3.4],
      ].map(([y, z, length]) => (
        <Solid key={`${y}${z}`} geometry={s.rod} color={HULL_DARK} position={[0, y, z]} rotation={[0, 0, Math.PI / 2]} scale={[0.05, length, 0.05]} />
      ))}
      <mesh geometry={b.square} material={rogerMaterials().sail} position={[0, 5.5, MAIN_Z + 0.15]} scale={[3.4, 2.1, 1]} castShadow />
      <Sheet geometry={b.square} color={SAIL} position={[0, 3.5, MAIN_Z + 0.15]} scale={[3.8, 1.8, 1]} />
      <Sheet geometry={b.square} color={SAIL} position={[0, 4.95, MIZZEN_Z + 0.15]} scale={[2.8, 1.7, 1]} />
      <Sheet geometry={b.square} color={SAIL} position={[0, 3.25, MIZZEN_Z + 0.15]} scale={[3.2, 1.3, 1]} />
      <Solid geometry={s.rod} color={HULL_DARK} position={[0, 1.3, 5.6]} rotation={[1.22, 0, 0]} scale={[0.07, 3, 0.07]} />
      <Solid geometry={s.rod} color={HULL} position={[0, 7.04, MAIN_Z]} scale={[0.5, 0.42, 0.5]} />

      {/* Loot and stores on deck */}
      <Solid geometry={b.box} color="#7a4a2a" position={[0, DECK + 0.18, -1.75]} scale={[0.6, 0.36, 0.4]} />
      <Solid geometry={s.rod} color="#7a4a2a" position={[0, DECK + 0.36, -1.75]} rotation={[0, 0, Math.PI / 2]} scale={[0.2, 0.6, 0.2]} />
      {[1, -1].map((side) => <Bit key={side} geometry={b.box} color={GOLD} position={[0.2 * side, DECK + 0.29, -1.75]} scale={[0.06, 0.6, 0.42]} />)}
      {[
        [0.42, -1.5],
        [0.5, -1.62],
        [-0.38, -1.45],
      ].map(([x, z]) => <Bit key={x} geometry={s.rod} color="#ffd84a" position={[x, DECK + 0.01, z]} scale={[0.06, 0.015, 0.06]} />)}
      {[1, -1].map((side) => (
        <group key={side} position={[1.3 * side, DECK + 0.25, -1.95]}>
          <Solid geometry={s.rod} color={WOOD} scale={[0.24, 0.5, 0.24]} />
          {[0.15, -0.15].map((y) => <Bit key={y} geometry={s.ring} color={HULL_DARK} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} scale={0.245} />)}
        </group>
      ))}
      <Solid geometry={s.taper} color={WOOD} position={[0.75, DECK + 0.09, 3.9]} rotation={[Math.PI, 0, 0]} scale={[0.13, 0.18, 0.13]} />
    </>
  )
}

export default function PirateShip() {
  const ship = useRef(null)
  const crew = useRef(null)

  useFrame(({ camera, clock }) => {
    const g = ship.current
    if (!g) return
    const t = clock.elapsedTime
    const { angle, x, z } = shipAt(t)
    g.position.set(x, 0.05 + Math.sin(t * 1.1) * 0.14, z)
    // Bow along the loop, anticlockwise; a gentle pitch and roll on the swell
    g.rotation.set(Math.sin(t * 0.7) * 0.025, Math.atan2(-Math.sin(angle), Math.cos(angle)), Math.sin(t * 0.8) * 0.04)
    if (crew.current) crew.current.visible = camera.position.distanceTo(g.position) < CREW_FAR
  })

  return (
    <group ref={ship} scale={SIZE}>
      <Ship />
      <Flag />
      <Captain />
      <group ref={crew}>
        <Deckhand look={CREW.bosun} x={-0.95} from={-1.4} to={2.7} seed={7} />
        <Deckhand look={CREW.gunner} x={0.95} from={-1.2} to={2.6} seed={23} />
        <Swabber />
        <Lookout />
      </group>
    </group>
  )
}

// --- On the map ---

// The wake the map pin trails: this many dots, each this many seconds further back along the loop
const WAKE_DOTS = 7
const WAKE_STEP_S = 7
// The map can't zoom out far enough to take in the whole loop, so while the ship is out of view its
// pin waits at the edge of the screen, toward it: this far from the middle (in screen halves),
// across and up and down, clear of the buttons along the top and bottom
const EDGE_X = 0.9
const EDGE_Y = 0.74
// Pins keep one size on screen: this much of a metre for each metre from the camera
const PIN_SCALE = 0.04
// How far in front of the camera an edge pin is placed (any distance does; it keeps the same size)
const EDGE_DEPTH = 100
const onScreen = new THREE.Vector3()

/** A round map badge: the Jolly Roger on the flag's black, ringed in gold. */
function pinTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = FLAG
  ctx.beginPath()
  ctx.arc(64, 64, 58, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 6
  ctx.strokeStyle = GOLD
  ctx.stroke()
  drawJollyRoger(ctx, 64, 58, 38, FLAG)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** One soft white dot of the wake. */
function dotTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  const glow = ctx.createRadialGradient(16, 16, 2, 16, 16, 15)
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)')
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 32, 32)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/**
 * The ship on the map, like Coco's pin: a Jolly Roger badge over it, the same size on screen however
 * far out the map is zoomed, trailing a fading wake of dots along the way it came, so you can see it
 * moving and which way (the dots bunch up as it slows to look round). It follows the same clock as
 * the ship, so it is always over it. While the ship is out of view the badge waits at the edge of
 * the screen in its direction, sliding along as the ship sails, so it can always be found.
 */
export function PirateMapPin() {
  const pin = useRef(null)
  const dots = useRef([])
  const drawn = useMemo(() => {
    const dot = dotTexture()
    return {
      pin: pinTexture(),
      dot,
      wake: Array.from({ length: WAKE_DOTS }, (_, k) => new THREE.SpriteMaterial({ map: dot, depthTest: false, transparent: true, opacity: 0.85 * (1 - k / WAKE_DOTS) })),
    }
  }, [])
  useEffect(
    () => () => {
      drawn.pin.dispose()
      drawn.dot.dispose()
      for (const material of drawn.wake) material.dispose()
    },
    [drawn],
  )
  useFrame(({ camera, clock }) => {
    if (!pin.current) return
    const t = clock.elapsedTime
    const now = shipAt(t)
    // Where the masthead falls on screen; behind the camera, the way to turn is the other way
    onScreen.set(now.x, 9 * SIZE, now.z).project(camera)
    const behind = onScreen.z > 1
    let x = behind ? -onScreen.x : onScreen.x
    let y = behind ? -onScreen.y : onScreen.y
    const away = behind || Math.abs(x) > EDGE_X || Math.abs(y) > EDGE_Y
    let size
    if (away) {
      // Pulled in along the line from the middle of the screen until it meets the edge
      const pull = Math.min(EDGE_X / Math.max(Math.abs(x), 1e-6), EDGE_Y / Math.max(Math.abs(y), 1e-6))
      x *= pull
      y *= pull
      onScreen.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize()
      size = EDGE_DEPTH * PIN_SCALE
      pin.current.position.copy(camera.position).addScaledVector(onScreen, EDGE_DEPTH)
    } else {
      size = Math.max(5, Math.hypot(camera.position.x - now.x, camera.position.y - 9 * SIZE, camera.position.z - now.z) * PIN_SCALE)
      pin.current.position.set(now.x, 9 * SIZE + size / 2, now.z)
    }
    pin.current.scale.set(size, size, 1)
    dots.current.forEach((dot, k) => {
      if (!dot) return
      dot.visible = !away
      const back = shipAt(t - (k + 1) * WAKE_STEP_S)
      const dotSize = size * 0.34 * (1 - k / (WAKE_DOTS + 2))
      dot.position.set(back.x, 0.6, back.z)
      dot.scale.set(dotSize, dotSize, 1)
    })
  })
  return (
    <>
      <sprite ref={pin} renderOrder={13}>
        <spriteMaterial map={drawn.pin} depthTest={false} transparent />
      </sprite>
      {drawn.wake.map((material, k) => (
        <sprite key={k} ref={(sprite) => (dots.current[k] = sprite)} material={material} renderOrder={12} />
      ))}
    </>
  )
}
