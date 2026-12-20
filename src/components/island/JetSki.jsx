'use client'

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { jetSkiModel } from './jetSkiModel'
import { SEA_SURFACE } from './terrain'
import { outline, toon } from './toon'

const { clamp, damp, smoothstep } = THREE.MathUtils
const SPACING = 0.22
const LIFETIME = 0.86
const SAMPLES = 52
const ignorePointer = () => {}

// Store the stern's path in island coordinates so old foam stays behind on a turn.
function createWake() {
  return {
    samples: Array.from({ length: SAMPLES }, () => ({ age: LIFETIME })),
    cursor: 0,
    distance: 0,
    previous: null,
    speed: 0,
    dummy: new THREE.Object3D(),
  }
}

function leaveFoam(wake, position, yaw, travel) {
  wake.distance += travel
  while (wake.distance >= SPACING) {
    wake.distance -= SPACING
    const sample = wake.samples[wake.cursor]
    wake.cursor = (wake.cursor + 1) % SAMPLES
    sample.yaw = yaw
    sample.x = position.x - Math.sin(yaw) * (1.06 + wake.distance)
    sample.z = position.z - Math.cos(yaw) * (1.06 + wake.distance)
    sample.age = 0
    sample.power = smoothstep(wake.speed, 0.3, 10)
  }
}

function drawWake(wake, mesh, position, yaw, dt) {
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const { dummy, samples } = wake
  const water = SEA_SURFACE - position.y + 0.012
  let count = 0
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]
    sample.age += dt
    if (sample.age >= LIFETIME) continue
    const t = sample.age / LIFETIME
    const dx = sample.x - position.x
    const dz = sample.z - position.z
    const x = dx * cos - dz * sin
    const z = dx * sin + dz * cos
    const angle = sample.yaw - yaw
    const size = (0.27 + sample.power * 0.73) * (1 - t)
    dummy.rotation.y = angle
    dummy.position.set(x, water, z)
    dummy.scale.set((0.18 + t * 0.44) * size, 0.036 * size, 0.33 * size)
    dummy.updateMatrix()
    mesh.setMatrixAt(count++, dummy.matrix)
    for (const side of [-1, 1]) {
      const jitter = Math.sin(i * 42.6 + side * 4)
      const spread = side * (0.36 + t * (0.63 + sample.power * 0.58) + jitter * 0.065)
      const px = x + spread * Math.cos(angle)
      const pz = z - spread * Math.sin(angle)
      dummy.position.set(px, water, pz)
      dummy.scale.set((0.14 + jitter * 0.04) * size, 0.052 * size, 0.275 * size)
      dummy.updateMatrix()
      mesh.setMatrixAt(count++, dummy.matrix)

      // Droplets rise in short ballistic arcs, then fall back into the wake.
      const rise = sample.age * ((2.3 + jitter * 0.91) * sample.power - 4.9 * sample.age)
      if (rise <= 0) continue
      dummy.position.y += rise
      dummy.scale.setScalar((0.034 + jitter * 0.011) * size)
      dummy.updateMatrix()
      mesh.setMatrixAt(count++, dummy.matrix)
    }
  }
  mesh.count = count
  if (count) mesh.instanceMatrix.needsUpdate = true
}

function Ride({ body, rider, craft }) {
  const foam = useRef(null)
  const trail = useRef(null)
  if (trail.current === null) trail.current = createWake()
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useLayoutEffect(() => {
    const avatar = rider.current
    return () => avatar?.rotation.set(0, 0, 0)
  }, [rider])

  // Measure the rendered movement. This also works for remote riders without
  // sending throttle or steering messages over the presence connection.
  useFrame((_, delta) => {
    if (!body.current || !craft.current || !rider.current || !foam.current) return
    const wake = trail.current
    const { position, rotation } = body.current
    const yaw = rotation.y
    const previous = wake.previous ??= { x: position.x, z: position.z, yaw }
    const dx = position.x - previous.x
    const dz = position.z - previous.z
    const travel = Math.hypot(dx, dz)
    const turn = yaw - previous.yaw
    previous.x = position.x
    previous.z = position.z
    previous.yaw = yaw
    const hull = craft.current
    if (reduced.matches || travel > 4) {
      hull.rotation.set(0, 0, 0)
      rider.current.rotation.copy(hull.rotation)
      foam.current.count = 0
      wake.speed = 0
      wake.distance = 0
      for (const sample of wake.samples) sample.age = LIFETIME
      return
    }
    // Match the time step used for travel, even when rendering falls behind.
    const dt = clamp(delta, 0.001, 0.05)
    const forward = dx * Math.sin(yaw) + dz * Math.cos(yaw)
    wake.speed = damp(wake.speed, forward / dt, 8, dt)
    const power = smoothstep(wake.speed, 0, 10)
    const steering = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)) / dt, -2, 2)
    const bank = damp(hull.rotation.z, -steering * 0.19 * power, 7, dt)
    const pitch = damp(hull.rotation.x, -0.07 * power, 5, dt)
    hull.rotation.set(pitch, 0, bank)
    rider.current.rotation.copy(hull.rotation)
    if (wake.speed > 0.3 && forward > 0) leaveFoam(wake, position, yaw, travel)
    drawWake(wake, foam.current, position, yaw, dt)
  })
  return (
    <instancedMesh ref={foam} args={[null, null, SAMPLES * 5]} frustumCulled={false} renderOrder={1} raycast={ignorePointer}>
      <sphereGeometry args={[1, 7, 4]} />
      <meshBasicMaterial color="#e5ffff" transparent opacity={0.76} depthWrite={false} />
    </instancedMesh>
  )
}

export default function JetSki({ body, rider }) {
  const craft = useRef(null)
  return (
    <>
      <group ref={craft} dispose={null}>
        <mesh geometry={jetSkiModel.body} material={toon('#ffffff', { vertexColors: true })} castShadow receiveShadow />
        <mesh geometry={jetSkiModel.hull} material={outline('#174358')} />
      </group>
      {body && <Ride body={body} rider={rider} craft={craft} />}
    </>
  )
}
