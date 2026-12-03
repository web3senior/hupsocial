'use client'

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt } from './terrain'
import { makePalmFrond } from './palmFrond'
import { toon } from './toon'

const oval = new THREE.SphereGeometry(1, 12, 9)
const leaf = makePalmFrond()
const trunk = new THREE.CylinderGeometry(0.13, 0.26, 3.2, 10)
const fruit = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(-0.15, 0.14, 0), new THREE.Vector3(-0.04, -0.22, 0), new THREE.Vector3(0.18, 0.09, 0),
), 9, 0.055, 7, false)
const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0.32, -0.14), new THREE.Vector3(0.12, 0.13, -0.43),
  new THREE.Vector3(0.36, 0.2, -0.55), new THREE.Vector3(0.38, 0.43, -0.53),
  new THREE.Vector3(0.27, 0.49, -0.48),
]), 14, 0.044, 7, false)

function Part({ geometry = oval, color, ...props }) {
  return <mesh geometry={geometry} material={toon(color)} {...props} />
}

export default function BananaGrove() {
  const arm = useRef(null)
  const head = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const bite = THREE.MathUtils.smoothstep(Math.sin(t * 1.65), -0.65, 0.65)
    arm.current.rotation.x = -bite * 1.15
    head.current.rotation.x = bite * (0.12 + 0.055 * Math.sin(t * 13))
  })
  return (
    <group position={[2, heightAt(2, 44), 44]}>
      <Part geometry={trunk} color="#87914c" position-y={1.6} />
      {Array.from({ length: 8 }, (_, i) => (
        <group key={i} position-y={3.15} rotation-y={i * 2.4}>
          <Part geometry={leaf} color={i % 2 ? '#579857' : '#81b65e'} rotation-x={i % 2 ? -0.54 : -0.06} scale={[1.45, 0.92, 0.7]} />
        </group>
      ))}
      <Part color="#657e37" position={[0, 2.84, 0.24]} scale={[0.07, 0.37, 0.08]} rotation-x={-0.65} />
      {Array.from({ length: 12 }, (_, i) => (
        <group key={i} position={[0, 2.65 - Math.floor(i / 4) * 0.17, 0.38]} rotation-y={i * 1.57 + Math.floor(i / 4) * 0.5}>
          <Part geometry={fruit} color={i < 4 ? '#dfab35' : '#f1cc48'} position-z={0.14} rotation-z={0.3} />
        </group>
      ))}
      <Part color="#93455c" position={[0, 2.05, 0.38]} scale={[0.1, 0.18, 0.1]} />
      <group position={[0.78, heightAt(2.78, 44.6) - heightAt(2, 44), 0.6]} rotation-y={-0.55} scale={1.3}>
        <Part geometry={tail} color="#94623c" />
        <Part color="#975f39" position-y={0.37} scale={[0.23, 0.32, 0.19]} />
        <group ref={head} position={[0, 0.77, 0]}>
          <Part color="#855536" scale={[0.235, 0.23, 0.2]} />
          <Part color="#e2ad7c" position={[0, -0.035, 0.14]} scale={[0.19, 0.145, 0.106]} />
          {[-1, 1].map((side) => (
            <group key={side}>
              <Part color="#d29b70" position={[side * 0.226, 0, 0]} scale={[0.082, 0.093, 0.055]} />
              <Part color="#352a27" position={[side * 0.072, 0.033, 0.222]} scale={[0.021, 0.026, 0.014]} />
            </group>
          ))}
        </group>
        {[-1, 1].map((side) => <Part key={side} color="#855536" position={[side * 0.18, 0.12, 0.13]} scale={[0.115, 0.12, 0.2]} />)}
        <Part color="#975f39" position={[-0.2, 0.39, 0.1]} scale={[0.07, 0.19, 0.09]} />
        <group ref={arm} position={[0.16, 0.52, 0]}>
          <Part color="#975f39" position={[0, -0.055, 0.14]} scale={[0.076, 0.082, 0.19]} />
          <Part color="#dfaa7a" position={[0, -0.06, 0.28]} scale={[0.07, 0.073, 0.07]} />
          <Part geometry={fruit} color="#ffce3b" position={[-0.06, -0.014, 0.3]} rotation-z={-0.75} scale={0.7} />
          <Part color="#f4dd9e" position={[-0.13, 0.08, 0.3]} scale={[0.045, 0.09, 0.045]} />
        </group>
      </group>
    </group>
  )
}
