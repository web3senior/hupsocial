'use client'

/**
 * @file components/island/PirateGuards.jsx
 * @description Skull Cove's guards: four pirates with muskets (one pacing the dock, one at the fort,
 * one at the top of the cliff stairs, one minding the chest on the treasure islet) and the fort's
 * two cannons. Come within range and a guard turns on you: a red "!" over his head, the musket comes
 * up and a red line follows you, then holds still on where you were and he fires. Still standing
 * there, you're hit; moved, he missed. Out on the water (rowing or swimming) the cannons lob balls,
 * a red ring on the sea showing where each will land. A hit costs a heart and throws you back
 * (coveDanger); with none left you wash up by the pier. Drawn in the cove's own frame (inside
 * PirateIsland's group), and played out on your own screen only: other players' guards are theirs.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { COVE, coveAt, coveLocal, groundAt } from './terrain'
import { VISITOR } from './crowd'
import { hurt, tickDanger } from './coveDanger'
import { CREW, Pirate } from './PirateShip'
import { advanceStride } from './islanderGait'
import { poseIslander } from './islanderMotion'
import { coveGround } from './pirateIslandModel'
import { outline, toon } from './toon'

// --- Settings ---

/** Pirates are drawn this many times the ship crew's size (about a unit tall). */
const SIZE = 1.7
/** How far a guard sees you from, and how far up or down (metres). */
const SIGHT = 18
const SIGHT_HEIGHT = 6
/** Seconds from the musket coming up to the shot, the share of it the aim still follows you, and the reload. */
const AIM = [1.2, 1.8]
const FOLLOW_SHARE = 0.7
const RELOAD = 3.4
/** How close to where he aimed you must still be for a shot to hit, and how hard it throws you (metres a second). */
const HIT_RADIUS = 1
const MUSKET_PUSH = 7
/** The cannons: their reach over the water, the time between shots, a ball's flight, its splash and push. */
const CANNON_RANGE = [9, 55]
const CANNON_EVERY = 4.5
const FLIGHT = 1.8
const FLIGHT_PEAK = 9
const SPLASH_RADIUS = 2.6
const CANNON_PUSH = 9
/** Seconds after one guard fires before another may take aim: only one aims at you at a time. */
const TURN_GAP = 2
/** Within this of the cove's middle you're "near" (the hearts show), and the guards bother to think. */
const NEAR = 75

/** The guards: where they stand (or pace between), which way they face at rest, and how they look. */
const GUARDS = [
  { from: [1.4, 9.5], to: [1.4, 16.2], face: 0, look: CREW.bosun },
  { from: [11.6, 1.2], face: 0.6, look: CREW.gunner },
  { from: [11.6, -6.9], face: 0.3, look: CREW.swabber },
  {
    from: [-19.4, 3.4],
    to: [-16.4, 0.3],
    face: 0,
    look: { skin: '#c98d65', coat: '#2f3a4f', trousers: '#5a3420', boots: '#1b1b24', hat: 'tricorn', hatColor: '#3a2a20', beard: '#1f1a1c', patch: true },
  },
]

/** The cannons' muzzles, in the cove's frame (the fort's guns, pirateIslandModel). */
const MUZZLES = [
  [12.17, 1.5, 4.94],
  [15.29, 1.5, 2.66],
]

// --- Helpers ---

/** Where someone stands at a point in the cove's frame: a deck, the land, or the sea floor. */
const standAt = (x, z) => {
  const at = coveAt(x, z)
  return groundAt(at.x, at.z) ?? coveGround(x, z)
}

/** A direction in the cove's frame, turned onto the map. */
const toMap = (dx, dz) => {
  const origin = coveAt(0, 0)
  const at = coveAt(dx, dz)
  return { x: at.x - origin.x, z: at.z - origin.z }
}

/** Where you are, in the cove's frame (`y` at your middle), or null before you've stood anywhere. */
const visitorHere = (out) => {
  if (!VISITOR.known) return null
  const local = coveLocal(VISITOR.x, VISITOR.z)
  out.set(local.x, VISITOR.y + (VISITOR.swim ? 1.1 : 0.9), local.z)
  return out
}

const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** Stretches a unit-tall rod (a line) from `a` to `b`. */
const stretch = (mesh, a, b) => {
  const length = a.distanceTo(b)
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(UP, B.copy(b).sub(a).normalize())
  mesh.scale.set(1, length, 1)
}
const UP = new THREE.Vector3(0, 1, 0)
const B = new THREE.Vector3()

let alarmTexture = null
/** A red "!" in a white bubble, over a guard who's seen you. */
const alarmMaterial = () => {
  if (!alarmTexture) {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(32, 32, 28, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#e23b2e'
    ctx.font = 'bold 46px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('!', 32, 35)
    alarmTexture = new THREE.CanvasTexture(canvas)
    alarmTexture.colorSpace = THREE.SRGBColorSpace
  }
  return new THREE.SpriteMaterial({ map: alarmTexture, depthTest: false, transparent: true })
}

// --- A guard ---

/** A musket held in the root: stock and barrel along +y, its muzzle at the top. */
function Musket({ musket }) {
  return (
    <group ref={musket}>
      <mesh material={toon('#7a4a2a')} position={[0, 0.12, 0]} scale={[0.05, 0.3, 0.07]}>
        <boxGeometry />
      </mesh>
      <mesh material={toon('#34343c')} position={[0, 0.5, 0.01]} scale={[0.022, 0.55, 0.022]}>
        <cylinderGeometry args={[1, 1, 1, 8]} />
      </mesh>
    </group>
  )
}

/**
 * Whose turn it is: the guard aiming at you now (only one at a time), and when the last shot was
 * fired, so the next waits TURN_GAP.
 */
const TURN = { aiming: null, firedAt: -Infinity }

/** One guard's thinking for a frame: pace, spot you, aim, fire, reload. Moves his figure and his effects. */
function guardFrame(g, view, you, dt, time) {
  const { rig, body, musket, line, flash, alarm } = view
  if (!rig.root || !body) return
  // The frame clock restarts at 0 when the page's frame loop pauses
  if (time < TURN.firedAt) TURN.firedAt = -Infinity
  const spotted = you && Math.hypot(you.x - g.x, you.z - g.z) < SIGHT && Math.abs(you.y - g.y) < SIGHT_HEIGHT
  if (g.phase === 'watch') {
    if (g.to) {
      // Pacing his beat, there and back
      g.walk += dt * 0.12
      const t = 0.5 - 0.5 * Math.cos(g.walk)
      g.x = g.from[0] + (g.to[0] - g.from[0]) * t
      g.z = g.from[1] + (g.to[1] - g.from[1]) * t
      g.y = standAt(g.x, g.z)
      const heading = Math.sin(g.walk) >= 0 ? Math.atan2(g.to[0] - g.from[0], g.to[1] - g.from[1]) : Math.atan2(g.from[0] - g.to[0], g.from[1] - g.to[1])
      g.facing += turnBetween(g.facing, heading) * Math.min(1, dt * 4)
    } else g.facing += turnBetween(g.facing, g.face + Math.sin(time * 0.3 + g.x) * 0.8) * Math.min(1, dt * 2)
    g.cool -= dt
    if (spotted && g.cool <= 0 && !TURN.aiming && time - TURN.firedAt > TURN_GAP) {
      TURN.aiming = g
      g.phase = 'aim'
      g.t = 0
      g.aim = AIM[0] + Math.random() * (AIM[1] - AIM[0])
    }
  } else if (g.phase === 'aim') {
    g.t += dt
    if (g.t < g.aim * FOLLOW_SHARE && you) g.target.copy(you)
    g.facing += turnBetween(g.facing, Math.atan2(g.target.x - g.x, g.target.z - g.z)) * Math.min(1, dt * 10)
    // Lost sight of you before he could fire: he lowers the musket and someone else may try
    if (!spotted && g.t < g.aim * FOLLOW_SHARE) {
      g.phase = 'watch'
      g.cool = 1
      TURN.aiming = null
    } else if (g.t >= g.aim) {
      TURN.aiming = null
      TURN.firedAt = time
      g.phase = 'reload'
      g.t = 0
      g.shot = 0.09
      // Still where he aimed? Then it's a hit, thrown away from him
      if (you && you.distanceTo(g.target) < HIT_RADIUS) {
        const push = toMap(you.x - g.x, you.z - g.z)
        hurt(push.x, push.z, MUSKET_PUSH)
      }
    }
  } else {
    g.t += dt
    if (g.t > RELOAD) {
      g.phase = 'watch'
      g.cool = 0.4 + Math.random() * 1.6
    }
  }

  // His figure: where he stands, his walk, his arms and the musket up or on his shoulder
  const distance = Math.hypot(g.x - body.position.x, g.z - body.position.z)
  advanceStride(rig.stride, distance, dt, false)
  poseIslander(rig.figure, { ...rig.stride, time, delta: dt })
  body.position.set(g.x, g.y, g.z)
  body.rotation.y = g.facing
  const aiming = g.phase === 'aim' ? 1 : 0
  g.raise += (aiming - g.raise) * Math.min(1, dt * 8)
  rig.armR.rotation.set(-0.3 - 1.25 * g.raise, 0, -0.1 + 0.2 * g.raise)
  rig.armL.rotation.set(-0.5 - 0.9 * g.raise, 0, 0.35 * g.raise)
  musket.position.set(-0.08 + 0.02 * g.raise, 0.38 + 0.35 * g.raise, 0.16 + 0.1 * g.raise)
  musket.rotation.set((Math.PI / 2) * g.raise, 0, 0.75 * (1 - g.raise))

  // The muzzle (in the cove's frame), the aim line from it, the flash and the "!"
  g.muzzle.set(g.x + Math.sin(g.facing) * 1.5, g.y + 1.25, g.z + Math.cos(g.facing) * 1.5)
  line.visible = g.phase === 'aim' || g.shot > 0
  if (line.visible) {
    stretch(line, g.muzzle, g.target)
    line.material.color.set(g.shot > 0 ? '#ffe27a' : '#ff3b30')
    line.material.opacity = g.shot > 0 ? 0.95 : 0.15 + 0.55 * Math.min(1, g.t / (g.aim * FOLLOW_SHARE))
  }
  flash.visible = g.shot > 0
  flash.position.copy(g.muzzle)
  g.shot = Math.max(0, g.shot - dt)
  alarm.visible = g.phase === 'aim'
  alarm.position.set(g.x, g.y + 2.6 + Math.sin(time * 8) * 0.05, g.z)
}

function Guard({ guard, you }) {
  const rig = useRef({})
  const body = useRef(null)
  const musket = useRef(null)
  const line = useRef(null)
  const flash = useRef(null)
  const alarm = useRef(null)
  const brain = useRef(null)
  const lineMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, depthWrite: false }), [])
  const flashMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.9 }), [])
  const alarmSprite = useMemo(() => alarmMaterial(), [])
  useEffect(
    () => () => {
      lineMaterial.dispose()
      flashMaterial.dispose()
      alarmSprite.dispose()
    },
    [lineMaterial, flashMaterial, alarmSprite],
  )
  useFrame(({ clock }, delta) => {
    if (!brain.current) {
      const [x, z] = guard.from
      brain.current = { ...guard, x, z, y: standAt(x, z), facing: guard.face, walk: 0, phase: 'watch', t: 0, cool: 0, raise: 0, shot: 0, aim: AIM[0], target: new THREE.Vector3(), muzzle: new THREE.Vector3() }
    }
    if (!you.current.near) return
    guardFrame(brain.current, { rig: rig.current, body: body.current, musket: musket.current, line: line.current, flash: flash.current, alarm: alarm.current }, you.current.at, Math.min(delta, 0.05), clock.elapsedTime)
  })
  const [x, z] = guard.from
  return (
    <>
      <group ref={body} position={[x, standAt(x, z), z]} rotation-y={guard.face} scale={SIZE}>
        <Pirate look={guard.look} rig={rig} worldScale={SIZE}>
          <Musket musket={musket} />
        </Pirate>
      </group>
      <mesh ref={line} material={lineMaterial} visible={false} renderOrder={3}>
        <cylinderGeometry args={[0.03, 0.03, 1, 6]} />
      </mesh>
      <mesh ref={flash} material={flashMaterial} visible={false}>
        <sphereGeometry args={[0.28, 10, 8]} />
      </mesh>
      <sprite ref={alarm} material={alarmSprite} scale={0.7} visible={false} renderOrder={4} />
    </>
  )
}

// --- The fort's cannons ---

/** The cannons for a frame: lob a ball at you on the water now and then, fly it, splash it, maybe hit. */
function cannonFrame(c, view, you, dt) {
  const { ball, ring, splash, smoke } = view
  const onWater = you && (VISITOR.boat || VISITOR.swim)
  const range = you ? Math.hypot(you.x - COVE.fort.x, you.z - COVE.fort.z) : Infinity
  c.wait -= dt
  if (!c.flying && onWater && range > CANNON_RANGE[0] && range < CANNON_RANGE[1] && c.wait <= 0) {
    c.flying = true
    c.t = 0
    c.wait = CANNON_EVERY
    c.gun = (c.gun + 1) % MUZZLES.length
    c.from.set(...MUZZLES[c.gun])
    c.to.set(you.x, 0, you.z)
    c.puff = 0.6
    smoke.position.copy(c.from)
  }
  ball.visible = c.flying
  ring.visible = c.flying
  if (c.flying) {
    c.t += dt
    const t = Math.min(1, c.t / FLIGHT)
    ball.position.lerpVectors(c.from, c.to, t)
    ball.position.y += Math.sin(Math.PI * t) * FLIGHT_PEAK
    ring.position.set(c.to.x, 0.06, c.to.z)
    const pulse = 1 + 0.08 * Math.sin(c.t * 14)
    ring.scale.set(SPLASH_RADIUS * pulse, SPLASH_RADIUS * pulse, 1)
    if (t >= 1) {
      c.flying = false
      c.splash = 0.7
      splash.position.copy(c.to)
      if (you && onWater && Math.hypot(you.x - c.to.x, you.z - c.to.z) < SPLASH_RADIUS) {
        const push = toMap(you.x - c.to.x || 0.01, you.z - c.to.z)
        hurt(push.x, push.z, CANNON_PUSH)
      }
    }
  }
  // The splash rising and falling back, the puff of smoke at the gun
  splash.visible = c.splash > 0
  if (c.splash > 0) {
    const age = 1 - c.splash / 0.7
    splash.scale.set(1 + age, Math.sin(Math.PI * age) * 3 + 0.01, 1 + age)
    c.splash -= dt
  }
  smoke.visible = c.puff > 0
  if (c.puff > 0) {
    smoke.scale.setScalar(0.6 + (0.6 - c.puff) * 2.5)
    c.puff -= dt
  }
}

function Cannons({ you }) {
  const ball = useRef(null)
  const ring = useRef(null)
  const splash = useRef(null)
  const smoke = useRef(null)
  const state = useRef({ flying: false, t: 0, wait: 1, gun: 0, splash: 0, puff: 0, from: new THREE.Vector3(), to: new THREE.Vector3() })
  const ringMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }), [])
  useEffect(() => () => ringMaterial.dispose(), [ringMaterial])
  useFrame((_, delta) => {
    if (!you.current.near) return
    cannonFrame(state.current, { ball: ball.current, ring: ring.current, splash: splash.current, smoke: smoke.current }, you.current.at, Math.min(delta, 0.05))
  })
  return (
    <>
      <group ref={ball} visible={false}>
        <mesh material={toon('#34343c')}>
          <sphereGeometry args={[0.28, 12, 10]} />
        </mesh>
        <mesh material={outline('#34343c')}>
          <sphereGeometry args={[0.28, 12, 10]} />
        </mesh>
      </group>
      <mesh ref={ring} material={ringMaterial} rotation-x={-Math.PI / 2} visible={false} renderOrder={3}>
        <ringGeometry args={[0.82, 1, 32]} />
      </mesh>
      <mesh ref={splash} material={toon('#ffffff')} visible={false}>
        <cylinderGeometry args={[0.5, 0.9, 1, 12]} />
      </mesh>
      <mesh ref={smoke} material={toon('#f2eee8')} visible={false}>
        <sphereGeometry args={[0.6, 10, 8]} />
      </mesh>
    </>
  )
}

// --- All of them ---

export default function PirateGuards() {
  // Where you are this frame in the cove's frame, and whether you're near enough to matter
  const you = useRef({ near: false, at: null, point: new THREE.Vector3() })
  useFrame(() => {
    const y = you.current
    y.at = visitorHere(y.point)
    y.near = Boolean(y.at) && Math.hypot(y.at.x, y.at.z) < NEAR
    tickDanger(y.near)
  })
  return (
    <>
      {GUARDS.map((guard, k) => (
        <Guard key={k} guard={guard} you={you} />
      ))}
      <Cannons you={you} />
    </>
  )
}
