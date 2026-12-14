'use client'

/**
 * @file components/island/ClubSteam.jsx
 * @description The Hup Club's fog machines blowing steam out across the dance floor: a low haze all
 * the time, and a big burst on the drop every sixteen beats (when the dancers change move,
 * clubDance), rolling out low, spreading and thinning as it drifts. The steam takes the club's
 * colours, the DJ's light scene, a bar each, bursting on a DJ's drop too, and shows more after
 * dark. Soft round puffs from one pool, drawn as points; far from the camera, nothing is blown.
 */

import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CLUB, CLUB_SPOTS } from './terrain'
import { STEAM_NOZZLE } from './clubModel'
import { CLUB_LIVE, clubBeat } from './clubLive'
import { SCENES } from './clubTracks'
import { SKY_UNIFORMS } from './daylight'

// How many puffs there can be at once, and how many a machine lets out each second
const POOL = 220
const HAZE_RATE = 5
const BURST_RATE = 55
// A burst lasts this many beats from the drop, every BURST_EVERY beats
const BURST_BEATS = 2.5
const BURST_EVERY = 16
// How fast a puff leaves the nozzle (m/s), how quickly the air slows it, and how long it lasts (s)
const PUSH = 2.6
const BURST_PUSH = 4.2
const DRAG = 1.1
const LIFE = [3.5, 6]
// A puff's size as it leaves, and as it ends (metres across)
const SIZE = [0.45, 2.6]
// Beyond this from the camera (metres), nothing is blown
const FAR = 90
// Each light scene's colours, mixed half with white: steam is pale
const TINTS = SCENES.map((scene) => scene.colors.map((color) => new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.5)))

const VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const FRAGMENT = /* glsl */ `
  uniform vec3 uTint;
  uniform float uDensity;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uTint, soft * soft * vAlpha * uDensity);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

/** The pool: each puff's place, drift, age and life, and the arrays the points are drawn from. */
function makeSteam() {
  const geometry = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(new Float32Array(POOL * 3), 3)
  const size = new THREE.BufferAttribute(new Float32Array(POOL), 1)
  const alpha = new THREE.BufferAttribute(new Float32Array(POOL), 1)
  for (const attribute of [position, size, alpha]) attribute.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  geometry.setAttribute('aSize', size)
  geometry.setAttribute('aAlpha', alpha)
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uTint: { value: new THREE.Color('#ffffff') }, uDensity: { value: 1 } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
  })
  return {
    geometry,
    material,
    velocity: new Float32Array(POOL * 3),
    age: new Float32Array(POOL).fill(Infinity),
    life: new Float32Array(POOL).fill(1),
    next: 0,
    owed: [0, 0],
  }
}

/** Lets one puff out of machine `machine` at the floor's height `top`, the faster in a burst. */
function puff(steam, machine, top, burst) {
  const i = steam.next
  steam.next = (steam.next + 1) % POOL
  const { x, z } = CLUB_SPOTS.steam[machine]
  const at = steam.geometry.attributes.position.array
  at[i * 3] = x + (Math.random() - 0.5) * 0.05
  at[i * 3 + 1] = top + STEAM_NOZZLE
  at[i * 3 + 2] = z + 0.47
  // Out across the floor, fanning a little toward its middle, hugging the floor
  const speed = (burst ? BURST_PUSH : PUSH) * (0.7 + Math.random() * 0.5)
  const spread = (Math.random() - 0.5) * 0.7 - Math.sign(x) * 0.18
  steam.velocity[i * 3] = Math.sin(spread) * speed
  steam.velocity[i * 3 + 1] = 0.05 + Math.random() * 0.12
  steam.velocity[i * 3 + 2] = Math.cos(spread) * speed
  steam.age[i] = 0
  steam.life[i] = LIFE[0] + Math.random() * (LIFE[1] - LIFE[0])
}

/** One step of the steam: new puffs out of the machines, the rest drifting, spreading and thinning. */
function blow(steam, delta, beat, top) {
  const dt = Math.min(delta, 0.05)
  // On every sixteenth beat, and over a DJ's drop
  const { drop } = CLUB_LIVE.state
  const burst = beat % BURST_EVERY < BURST_BEATS || (drop !== null && beat >= drop && beat < drop + BURST_BEATS + 1)
  steam.owed.forEach((owed, machine) => {
    let due = owed + dt * (burst ? BURST_RATE : HAZE_RATE)
    for (; due >= 1; due--) puff(steam, machine, top, burst)
    steam.owed[machine] = due
  })
  const { position, aSize: size, aAlpha: alpha } = steam.geometry.attributes
  const slow = Math.exp(-DRAG * dt)
  for (let i = 0; i < POOL; i++) {
    steam.age[i] += dt
    const t = steam.age[i] / steam.life[i]
    if (t >= 1) {
      alpha.array[i] = 0
      continue
    }
    for (let axis = 0; axis < 3; axis++) {
      steam.velocity[i * 3 + axis] *= slow
      position.array[i * 3 + axis] += steam.velocity[i * 3 + axis] * dt
    }
    // Never below the floor: it rolls along it
    position.array[i * 3 + 1] = Math.max(top + 0.15, position.array[i * 3 + 1])
    size.array[i] = SIZE[0] + (SIZE[1] - SIZE[0]) * Math.sqrt(t)
    alpha.array[i] = Math.min(1, steam.age[i] / 0.25) * (1 - t) ** 1.5 * 0.55
  }
  position.needsUpdate = true
  size.needsUpdate = true
  alpha.needsUpdate = true
  const { uniforms } = steam.material
  const tints = TINTS[CLUB_LIVE.state.scene] ?? TINTS[0]
  uniforms.uTint.value.copy(tints[Math.floor(beat / 4) % tints.length])
  uniforms.uDensity.value = 0.55 + 0.45 * SKY_UNIFORMS.uNight.value
}

const CLUB_POINT = new THREE.Vector3(CLUB.x, 3, CLUB.z)

/** @param {{ top: number }} props the club floor's height */
export default function ClubSteam({ top }) {
  const steam = useMemo(() => makeSteam(), [])
  // A puff's size in metres to pixels on screen (gl_PointSize counts the canvas's own pixels)
  const scale = useThree((state) => (state.size.height * state.viewport.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad((state.camera.fov ?? 50) / 2))))
  useEffect(
    () => () => {
      steam.geometry.dispose()
      steam.material.dispose()
    },
    [steam],
  )
  useFrame(({ camera }, delta) => {
    if (camera.position.distanceTo(CLUB_POINT) > FAR) return
    blow(steam, delta, clubBeat(), top)
  })
  return <points geometry={steam.geometry} material={steam.material} material-uniforms-uScale-value={scale} frustumCulled={false} renderOrder={4} />
}
