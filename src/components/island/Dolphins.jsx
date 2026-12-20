'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { dolphinPose, dolphinRoutes, dolphinShape, flight } from './dolphins'
import { visitorDistance, visitorPosition } from './visitor'
import { SEA_UNIFORMS } from './daylight'
import { toon } from './toon'

const dropCount = 7

/** A dolphin and calf swim the reef together. Shorten the wait between
 * jumps when a visitor comes close, without cutting a jump short. */
export default function Dolphins() {
  const bodies = useRef(null)
  const rings = useRef(null)
  const spray = useRef(null)
  const shape = useMemo(() => dolphinShape(), [])
  const routes = useMemo(() => dolphinRoutes(), [])
  const swimmers = useRef(null)
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const pose = useMemo(() => ({}), [])
  const surface = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffffff' }), [])
  useEffect(() => () => {
    shape.dispose()
    surface.dispose()
  }, [shape, surface])

  useFrame(({ scene, clock }, delta) => {
    const body = bodies.current
    if (!body || (motion.matches && body.userData.placed)) return
    const dt = motion.matches ? 0 : Math.min(delta, 0.1)
    const visitor = visitorPosition(scene, clock.elapsedTime)
    const pods = swimmers.current ??= routes.map(route => ({
      ...route, jump: route.phase - 5, time: route.phase, near: false,
    }))
    surface.color.copy(SEA_UNIFORMS.uFoam.value)
    let splashes = 0
    for (let i = 0; i < pods.length; i++) {
      const pod = pods[i]
      const near = visitorDistance(visitor, pod.x, pod.z) < 27
      if (near && !pod.near && pod.jump < -0.5) pod.jump = -0.5
      pod.near = near
      pod.time += dt
      pod.jump += dt
      if (pod.jump > flight + 1.65) pod.jump = near ? -0.8 : -4.5 - (i % 5)

      for (let k = 0; k < 2; k++) {
        const jump = pod.jump - 0.48 * k
        const time = pod.time - k * 0.32
        dolphinPose(pose, pod, time, jump, k === 1)
        dummy.position.set(pose.x, pose.y, pose.z)
        dummy.rotation.set(pose.pitch, pose.yaw, 0.13 * Math.sin(time * 2), 'YXZ')
        dummy.scale.setScalar(k ? 0.7 : 1)
        dummy.updateMatrix()
        body.setMatrixAt(i * 2 + k, dummy.matrix)

        // Anchor spray to the point where each animal crossed the surface.
        const age = jump >= flight ? jump - flight : jump
        if (age < 0 || age > 0.82) continue
        dolphinPose(pose, pod, time - age, jump - age, k === 1)
        const r = (0.25 + 1.64 * age) * (k ? 0.74 : 1)
        dummy.position.set(pose.x, 0.052, pose.z)
        dummy.rotation.set(-Math.PI / 2, 0, 0)
        dummy.scale.set(r, r, 1)
        dummy.updateMatrix()
        rings.current.setMatrixAt(splashes, dummy.matrix)
        for (let j = 0; j < dropCount; j++) {
          const a = j * 2.4 + i
          const h = age * (3.4 + 0.7 * Math.cos(j) - 5.2 * age)
          dummy.position.set(pose.x + Math.cos(a) * r, 0.05 + h, pose.z + Math.sin(a) * r)
          dummy.scale.set(0.06, 0.115, 0.06).multiplyScalar(Math.max(0, 1 - age * 1.45))
          dummy.rotation.set(0, -a, -0.5)
          dummy.updateMatrix()
          spray.current.setMatrixAt(splashes * dropCount + j, dummy.matrix)
        }
        splashes++
      }
    }
    body.userData.placed = true
    rings.current.count = splashes
    spray.current.count = splashes * dropCount
    for (const mesh of [body, rings.current, spray.current]) mesh.instanceMatrix.needsUpdate = true
  })
  const count = routes.length * 2
  return (
    <>
      <instancedMesh ref={bodies} args={[shape, toon('#ffffff', { vertexColors: true }), count]} frustumCulled={false} />
      <instancedMesh ref={rings} args={[null, surface, count]} frustumCulled={false}>
        <ringGeometry args={[0.93, 1, 24]} />
      </instancedMesh>
      <instancedMesh ref={spray} args={[null, surface, count * dropCount]} frustumCulled={false}>
        <sphereGeometry args={[1, 5, 4]} />
      </instancedMesh>
    </>
  )
}
