'use client'

/**
 * @file components/island/PirateIsland.jsx
 * @description Skull Cove, the pirates' island out past the Reef ring: everything built once in
 * pirateIslandModel (the skull rock, tavern, fort, huts, stairs, rope bridge, chest and parrot), plus
 * what moves: the waterfall pouring off the skull's side, smoke from the tavern chimney, the Jolly
 * Roger on the crow's nest, the pirates' sloop moored at the dock, two pirates clinking mugs at the
 * table outside the tavern, rowboats bobbing in the shallows, and warm glows that light up at night.
 * Reached only by boat, or a long swim, and guarded (PirateGuards). The dock and palms are drawn with
 * the rest of the island's (Scenery).
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { COVE, COVE_SLOOP, SKULL_COVE } from './terrain'
import { FALLS_FROM, FALLS_TO, NEST, buildCove, coveGround } from './pirateIslandModel'
import { CREW, Pirate, Ship, rogerMaterials } from './PirateShip'
import { RowboatModel } from './Rowboat'
import { GlowSpot } from './GlowLights'
import PirateGuards from './PirateGuards'
import { outline, toon } from './toon'
import { wrapClock } from './daylight'

/** Beyond this from the camera (metres) the cove's small moving things aren't worth animating. */
const FAR = 140
/** How big the pirates and their sloop are drawn: the ship's crew are about a unit tall. */
const PIRATE_SIZE = 1.7
const PIRATE_BOAT = { paint: '#7a3a2a', stripe: '#e8d9b0', wood: '#b98552', rim: '#4a2a1a', oar: '#c9a06a' }

/** Whether the cove is near enough to the camera to animate. */
const near = (camera, at) => camera.position.distanceTo(at) < FAR
const COVE_POINT = new THREE.Vector3(SKULL_COVE.x, 4, SKULL_COVE.z)

// --- The waterfall ---

const FALL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const FALL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  #include <fog_pars_fragment>
  float hash(vec2 p) {
    // Sine-free: sin() of the large inputs a long stay builds up loses precision on many GPUs and
    // the noise turns blocky and steppy
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    float streak = noise(vec2(vUv.x * 9.0, vUv.y * 2.5 + uTime * 2.2));
    vec3 color = mix(vec3(0.55, 0.86, 0.98), vec3(1.0), smoothstep(0.55, 0.85, streak));
    color = mix(color, vec3(1.0), smoothstep(0.8, 1.0, vUv.y) * 0.6);
    float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    gl_FragColor = vec4(color, 0.88 * edge);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

/** A ribbon of falling water from the skull's ledge to the sea, bowed out as it drops, foam where it lands. */
function CoveFalls() {
  const skullY = coveGround(COVE.skull.x, COVE.skull.z)
  const geometry = useMemo(() => {
    const from = new THREE.Vector3(...FALLS_FROM)
    const to = new THREE.Vector3(...FALLS_TO)
    const plane = new THREE.PlaneGeometry(1, 1, 1, 16)
    const position = plane.attributes.position
    for (let i = 0; i < position.count; i++) {
      // uv.y runs 1 at the top to 0 at the bottom; widen as it falls, bow out from the rock
      const t = 1 - (position.getY(i) + 0.5)
      const width = 1.2 + 0.9 * t
      const bow = Math.sin(Math.PI * t) * 0.6 + t * t * 0.3
      position.setXYZ(i, from.x + (to.x - from.x) * t + position.getX(i) * width * 0.6, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t + bow + position.getX(i) * width * 0.8)
    }
    plane.computeVertexNormals()
    return plane
  }, [])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
        vertexShader: FALL_VERTEX,
        fragmentShader: FALL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      }),
    [],
  )
  const foam = useRef(null)
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  useFrame(({ camera, clock }) => {
    if (!near(camera, COVE_POINT)) return
    tick(material, foam.current, clock.elapsedTime)
  })
  return (
    <group position={[COVE.skull.x, skullY, COVE.skull.z]}>
      <mesh geometry={geometry} material={material} renderOrder={2} />
      <group ref={foam} position={[FALLS_TO[0], 0.1 - skullY, FALLS_TO[2] + 0.6]}>
        {[0, 1, 2, 3, 4].map((k) => (
          <mesh key={k} material={toon('#ffffff')} position={[Math.sin(k * 2.4) * 0.6, 0, Math.cos(k * 2.4) * 0.5]}>
            <sphereGeometry args={[0.38, 10, 8]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/** Moves the falls' water on and churns its foam. */
function tick(material, foam, t) {
  material.uniforms.uTime.value = wrapClock(t)
  foam?.children.forEach((blob, k) => {
    const pulse = 0.75 + 0.3 * Math.sin(t * 5 + k * 1.7)
    blob.scale.set(pulse, pulse * 0.55, pulse)
  })
}

// --- The tavern's chimney smoke ---

const PUFFS = 5
const SMOKE_LIFE = 5

function Smoke() {
  const puffs = useRef(null)
  const material = useMemo(() => new THREE.MeshToonMaterial({ color: '#f2eee8', transparent: true, opacity: 0.75, depthWrite: false }), [])
  useEffect(() => () => material.dispose(), [material])
  useFrame(({ camera, clock }) => {
    if (!puffs.current || !near(camera, COVE_POINT)) return
    drift(puffs.current, clock.elapsedTime)
  })
  const y = coveGround(COVE.tavern.x, COVE.tavern.z)
  return (
    <group ref={puffs} position={[COVE.tavern.x + 1.6, y + 5.8, COVE.tavern.z - 0.9]}>
      {Array.from({ length: PUFFS }, (_, k) => (
        <mesh key={k} material={material}>
          <sphereGeometry args={[0.32, 10, 8]} />
        </mesh>
      ))}
    </group>
  )
}

/** Each puff rises, grows and drifts downwind, then starts again at the chimney. */
function drift(group, t) {
  group.children.forEach((puff, k) => {
    const age = ((t + (k * SMOKE_LIFE) / PUFFS) % SMOKE_LIFE) / SMOKE_LIFE
    puff.position.set(age * 1.4 + Math.sin(t + k) * 0.15, age * 3.2, -age * 0.6)
    puff.scale.setScalar(0.6 + age * 1.6)
    puff.visible = age < 0.95
  })
}

// --- The Jolly Roger on the crow's nest ---

function CoveFlag() {
  const geometry = useMemo(() => new THREE.PlaneGeometry(1.6, 1, 10, 2), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ camera, clock }) => {
    if (!near(camera, COVE_POINT)) return
    ripple(geometry, clock.elapsedTime)
  })
  const y = coveGround(COVE.skull.x, COVE.skull.z)
  return (
    <group position={[COVE.skull.x + NEST.x, y + NEST.y + NEST.height + 2.1, COVE.skull.z + NEST.z]} rotation-y={0.4}>
      <mesh geometry={geometry} material={rogerMaterials().flag} position-x={0.85} castShadow />
    </group>
  )
}

/** Still at the pole, rippling more toward the fly. */
function ripple(geometry, t) {
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    const along = position.getX(i) / 1.6 + 0.5
    position.setZ(i, Math.sin(along * 5 - t * 6) * 0.14 * along)
  }
  position.needsUpdate = true
  geometry.computeVertexNormals()
}

// --- The moored sloop ---

function Sloop() {
  const ship = useRef(null)
  useFrame(({ camera, clock }) => {
    if (!ship.current || !near(camera, COVE_POINT)) return
    const t = clock.elapsedTime
    ship.current.position.y = Math.sin(t * 0.9) * 0.08
    ship.current.rotation.set(Math.sin(t * 0.6) * 0.012, 0, Math.sin(t * 0.7) * 0.025)
  })
  return (
    <group position={[COVE_SLOOP.x, 0, COVE_SLOOP.z]}>
      <group ref={ship}>
        <Ship />
        <group position={[0, 8.05, 1.8]} rotation-y={Math.PI / 2}>
          <mesh material={rogerMaterials().flag} position-x={0.65} scale={1.3}>
            <planeGeometry args={[1, 0.62]} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

// --- The pirates at the table ---

/** Sits a pirate down: legs forward under the table (his group already stands his hips on the stool). */
function seat(rig) {
  if (!rig.root) return
  rig.legL.rotation.x = -1.45
  rig.legR.rotation.x = -1.45
}

/** Now and then each lifts his mug to the other; between times he leans in to talk. */
function carouse(rig, t, beat) {
  if (!rig.root) return
  const cheer = Math.max(0, Math.sin(t * 0.7 + beat)) ** 3
  rig.armR.rotation.set(-0.4 - 2.2 * cheer, 0, -0.1)
  rig.armL.rotation.set(-0.9, 0, 0.25)
  rig.torso.rotation.x = 0.12 + 0.08 * Math.sin(t * 1.3 + beat)
  rig.head.rotation.set(-0.15 * cheer, 0.12 * Math.sin(t * 0.5 + beat), 0.06 * Math.sin(t * 2.1 + beat))
}

function Drinker({ look, side, beat }) {
  const rig = useRef({})
  useLayoutEffect(() => seat(rig.current), [])
  useFrame(({ camera, clock }) => {
    if (!near(camera, COVE_POINT)) return
    carouse(rig.current, clock.elapsedTime, beat)
  })
  return (
    <group position={[COVE.table.x + 1.15 * side, coveGround(COVE.table.x, COVE.table.z) + 0.5 - 0.36 * PIRATE_SIZE, COVE.table.z]} rotation-y={(-Math.PI / 2) * side} scale={PIRATE_SIZE}>
      <Pirate look={look} rig={rig} />
    </group>
  )
}

// --- Rowboats in the shallows and on the sand ---

const BOATS = [
  { x: -17.6, z: 4.4, turn: 2.6, beached: true },
  { x: -12.4, z: 8.4, turn: 0.7 },
  { x: 9.6, z: 10.2, turn: -0.5 },
]

function CoveBoat({ x, z, turn, beached, k }) {
  const boat = useRef(null)
  const ground = coveGround(x, z)
  useFrame(({ camera, clock }) => {
    if (beached || !boat.current || !near(camera, COVE_POINT)) return
    const t = clock.elapsedTime + k * 1.7
    boat.current.position.y = Math.sin(t * 1.2) * 0.05
    boat.current.rotation.set(Math.sin(t * 0.8) * 0.03, turn, Math.sin(t * 0.9) * 0.04)
  })
  return (
    <group position={[x, beached ? ground + 0.1 : 0, z]}>
      <group ref={boat} rotation={beached ? [0.05, turn, 0.22] : [0, turn, 0]}>
        <RowboatModel boat={PIRATE_BOAT} />
      </group>
    </group>
  )
}

// --- The whole cove ---

const INK = '#7a5a4a'

export default function PirateIsland() {
  const built = useMemo(() => buildCove(), [])
  useEffect(
    () => () => {
      built.body.dispose()
      built.hull.dispose()
      built.glow.dispose()
    },
    [built],
  )
  return (
    <group position={[SKULL_COVE.x, 0, SKULL_COVE.z]} rotation-y={SKULL_COVE.facing}>
      <mesh geometry={built.body} material={toon('#ffffff', { vertexColors: true })} castShadow receiveShadow />
      <mesh geometry={built.hull} material={outline(INK)} />
      <mesh geometry={built.glow} material={toon('#ffffff', { vertexColors: true, emissive: '#ff9a3c' })} />
      {built.lights.map((light, k) => (
        <GlowSpot key={k} position={light.at} color={light.color} intensity={2.2} distance={7} halo={light.halo} />
      ))}
      <CoveFalls />
      <Smoke />
      <CoveFlag />
      <Sloop />
      <Drinker look={CREW.bosun} side={-1} beat={0} />
      <Drinker look={CREW.gunner} side={1} beat={2.2} />
      {BOATS.map((boat, k) => (
        <CoveBoat key={k} k={k} {...boat} />
      ))}
      <PirateGuards />
    </group>
  )
}
