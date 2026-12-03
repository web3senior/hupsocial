'use client'

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PIER } from './terrain'
import { toon } from './toon'

const phases = [0, 0.39, 0.81, 2.7]

function tint(geometry, shade) {
  const color = new THREE.Color(shade)
  const count = geometry.attributes.position.count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.deleteAttribute('uv')
  return geometry
}

function gullGeometry() {
  const body = tint(new THREE.SphereGeometry(1, 10, 7).scale(0.14, 0.13, 0.39), '#eee9d9')
  const head = tint(new THREE.SphereGeometry(0.13, 9, 6).translate(0, 0.085, 0.27), '#fff9e7')
  const bill = tint(new THREE.ConeGeometry(0.055, 0.17, 5).rotateX(Math.PI / 2).translate(0, 0.075, 0.44), '#e59d39')
  const wing = new THREE.BufferGeometry()
  wing.setAttribute('position', new THREE.Float32BufferAttribute([
    0.06, 0.05, 0.16, 0.08, 0.04, -0.21, 0.55, 0.18, 0.10,
    0.54, 0.17, -0.12, 0.83, 0.11, -0.07, 1.08, 0.04, -0.30,
  ], 3))
  wing.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4])
  wing.computeVertexNormals()
  tint(wing, '#c5cdd1')
  const ink = new THREE.Color('#343f50')
  wing.attributes.color.setXYZ(5, ink.r, ink.g, ink.b)
  const otherWing = wing.clone().scale(-1, 1, 1)
  const parts = [body, head, bill, wing, otherWing]
  const model = mergeGeometries(parts)
  const positions = model.attributes.position
  const raised = positions.clone()
  const wingStart = body.attributes.position.count + head.attributes.position.count + bill.attributes.position.count
  for (let i = wingStart; i < positions.count; i++) {
    const span = Math.abs(positions.getX(i))
    raised.setXYZ(i, positions.getX(i) * (1 - 0.16 * span), positions.getY(i) + span * 0.58, positions.getZ(i))
  }
  model.morphAttributes.position = [raised]
  parts.forEach((part) => part.dispose())
  return model
}

export default function Gulls() {
  const geometry = useMemo(() => gullGeometry(), [])
  const birds = useRef([])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    birds.current.forEach((bird, i) => {
      if (!bird) return
      // R3F builds the mesh before giving it the geometry, so three never set up the flap's morph
      // weights; set them up once it has the geometry
      if (!bird.morphTargetInfluences) bird.updateMorphTargets()
      if (!bird.morphTargetInfluences) return
      const angle = t * 0.24 + phases[i]
      const radius = 12 + i * 0.8
      bird.position.set(
        PIER.start.x + radius * Math.cos(angle),
        8 + i * 0.65 + Math.sin(angle * 2) * 0.65,
        PIER.start.z + 7 + 7 * Math.sin(angle),
      )
      bird.rotation.set(0, Math.atan2(-radius * Math.sin(angle), 7 * Math.cos(angle)), -0.18, 'YXZ')
      const beat = (1 + Math.sin(t * 7.5 + i * 2)) / 2
      const flapping = THREE.MathUtils.smoothstep(Math.sin(t * 0.85 + i), -0.5, 0.5)
      bird.morphTargetInfluences[0] = 0.08 + 0.92 * beat * flapping
    })
  })
  return phases.map((phase, i) => (
    <mesh
      key={phase}
      ref={(bird) => { birds.current[i] = bird }}
      geometry={geometry}
      material={toon('#ffffff', { vertexColors: true, side: THREE.DoubleSide })}
    />
  ))
}
