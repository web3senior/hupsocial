'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { buildIslander } from './islanderFigure'
import { HIP, SWIM_TILT } from './Walker'
import { poseIslander } from './islanderMotion'
import { poseFlamingoRider } from './islanderPose'
import { SEA_SURFACE, SWIM_Y } from './terrain'
import { SWIMMERS, swimmerLook, swimPose } from './swimLanes'
import { SEA_UNIFORMS } from './daylight'
import { flamingoFloat } from './beachModels'

const wakeCount = 5
const waterline = SWIM_Y + HIP + 0.055

function Flamingo() {
  const geometry = useMemo(() => flamingoFloat(), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.34} />
    </mesh>
  )
}

function Swimmer({ lane, adult }) {
  const body = useRef(null)
  const tilt = useRef(null)
  const wake = useRef(null)
  const pose = useMemo(() => ({}), [])
  const ripple = useMemo(() => new THREE.Object3D(), [])
  const tint = useMemo(() => new THREE.Color(), [])
  const figure = useMemo(() => buildIslander(swimmerLook(lane, adult)), [lane, adult])
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useEffect(() => () => figure.dispose(), [figure])

  useFrame(({ clock }, delta) => {
    const time = motion.matches ? 0 : clock.elapsedTime
    const { x, z, heading, stroke } = swimPose(pose, lane, time)
    if (lane.floating) {
      const swell = Math.sin(time * 0.91 + lane.phase)
      body.current.position.set(x, SEA_SURFACE + 0.065 + 0.022 * swell, z)
      body.current.rotation.set(0.023 * swell, heading + Math.PI, 0.034 * Math.cos(time * 0.73), 'YXZ')
      tilt.current.rotation.x = -Math.PI / 2
      poseFlamingoRider(figure.rig, time)
      return
    }
    body.current.position.set(x, waterline + 0.035 * Math.sin(stroke * 2), z)
    body.current.rotation.y = heading
    tilt.current.rotation.set(SWIM_TILT, 0, Math.sin(stroke) * 0.15)
    poseIslander(figure, { phase: stroke, amount: 1, swim: 1, time, delta: motion.matches ? 1 : delta })
    // Breathe to the side on the recovery stroke.
    const breath = Math.max(0, Math.cos(stroke - 0.6))
    figure.rig.head.rotation.set(-0.49 - 0.12 * breath, 0.78 * breath, 0)

    // Ripples stay on the water at past positions as the swimmer turns.
    const mesh = wake.current
    mesh.material.color.copy(SEA_UNIFORMS.uFoam.value)
    for (let i = 0; i < wakeCount; i++) {
      const age = ((time * 3.6 + lane.phase) % 1 + i) / wakeCount
      const past = swimPose(pose, lane, time - age * 1.4)
      ripple.position.set(past.x, SEA_SURFACE + 0.025, past.z)
      ripple.rotation.set(-Math.PI / 2, past.heading, 0, 'YXZ')
      ripple.scale.set(0.32 + age * 0.33, 0.16 + age * 0.14, 1)
      ripple.updateMatrix()
      mesh.setMatrixAt(i, ripple.matrix)
      mesh.setColorAt(i, tint.setScalar(THREE.MathUtils.smoothstep(age, 0, 0.13) * (1 - age) ** 2))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  })

  return (
    <>
      <group ref={body}>
        {lane.floating && <Flamingo />}
        <group ref={tilt} position-y={lane.floating ? 0.27 : 0}>
          <group position-y={lane.floating ? -figure.rig.pelvis.position.y * figure.root.scale.y : -HIP}>
            <primitive object={figure.root} />
          </group>
        </group>
      </group>
      {!lane.floating && (
        <instancedMesh ref={wake} args={[null, null, wakeCount]} frustumCulled={false} renderOrder={1}>
          <ringGeometry args={[0.87, 1, 24, 1, Math.PI, Math.PI]} />
          <meshBasicMaterial transparent opacity={0.36} blending={THREE.AdditiveBlending} depthWrite={false} />
        </instancedMesh>
      )}
    </>
  )
}

export default function Swimmers({ adult = false }) {
  return SWIMMERS.map(lane => <Swimmer key={lane.seed} lane={lane} adult={Boolean(lane.nude) && adult} />)
}
