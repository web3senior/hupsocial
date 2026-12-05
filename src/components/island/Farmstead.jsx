'use client'

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt } from './terrain'
import { toon } from './toon'

const sphere = new THREE.SphereGeometry(1, 12, 9)
const chickenColors = ['#fff3d4', '#d7aa70', '#e6e2d4', '#c8874b', '#fff8e9']
const worldXZ = (farm, x, z) => ({
  x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn),
  z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn),
})

function Part({ color, position, scale, geometry = sphere, rotation }) {
  return <mesh geometry={geometry} material={toon(color)} position={position} scale={scale} rotation={rotation} castShadow />
}

function Chicken({ farm, index, rooster = false, sitting = false }) {
  const root = useRef(null)
  const body = useRef(null)
  const phase = index * 1.71
  const radius = 2.4 + (index % 3) * 0.55
  useFrame(({ clock }) => {
    const time = clock.elapsedTime * (sitting ? 0.25 : 0.52) + phase
    const angle = sitting ? phase : time * 0.37
    const x = Math.cos(angle) * radius
    const z = 2.4 + Math.sin(angle) * radius * 0.64
    const world = worldXZ(farm, x, z)
    root.current.position.set(x, heightAt(world.x, world.z) - farm.y, z)
    root.current.rotation.y = -angle + Math.PI / 2
    body.current.position.y = sitting ? 0.24 : 0.3 + Math.abs(Math.sin(time * 3.2)) * 0.055
    body.current.rotation.z = sitting ? 0.04 : Math.sin(time * 3.2) * 0.045
  })

  const color = rooster ? '#b96736' : chickenColors[index % chickenColors.length]
  return (
    <group ref={root}>
      <group ref={body} position-y={0.3}>
        <Part color={color} position={[0, 0.08, 0]} scale={rooster ? [0.34, 0.3, 0.46] : [0.3, 0.27, 0.38]} />
        <Part color={color} position={[0, 0.3, 0.26]} scale={[0.21, 0.23, 0.22]} />
        <Part color="#f0c943" position={[0, 0.23, 0.47]} scale={[0.14, 0.075, 0.13]} />
        <Part color="#e59b33" position={[0, 0.2, 0.58]} scale={[0.12, 0.065, 0.1]} />
        <Part color="#27252a" position={[-0.075, 0.34, 0.43]} scale={[0.035, 0.04, 0.025]} />
        <Part color="#27252a" position={[0.075, 0.34, 0.43]} scale={[0.035, 0.04, 0.025]} />
        {rooster && <>
          <Part color="#c64f42" position={[0, 0.54, 0.27]} scale={[0.075, 0.13, 0.065]} />
          <Part color="#c64f42" position={[0.21, 0.12, -0.28]} scale={[0.085, 0.14, 0.09]} />
        </>}
        {[-1, 1].map((side) => <Part key={side} color="#e59b33" position={[side * 0.13, -0.19, 0.04]} scale={[0.04, 0.17, 0.045]} rotation={[0, 0, side * 0.06]} />)}
        {[0, 1, 2].map((feather) => <Part key={feather} color={rooster ? ['#315d8f', '#3d6c9c', '#d09b42'][feather] : color} position={[-0.17 + feather * 0.13, 0.28, -0.35]} scale={[0.11, 0.12, 0.27]} rotation={[0.28, 0, (feather - 1) * 0.34]} />)}
      </group>
    </group>
  )
}

function Coop() {
  return (
    <group position={[-3.4, 0, -1.6]}>
      <mesh position={[0, 1, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.2, 2, 3.4]} />
        <meshToonMaterial color="#f4dfb6" />
      </mesh>
      <mesh position={[0, 0.12, 0]} material={toon('#9d6a41')} castShadow>
        <boxGeometry args={[4.34, 0.16, 3.52]} />
      </mesh>
      <mesh position={[0, 2.38, 0]} rotation-y={Math.PI / 4} castShadow>
        <coneGeometry args={[3.1, 1.15, 4]} />
        <meshToonMaterial color="#ce7652" />
      </mesh>
      <mesh position={[0, 0.52, 1.72]}>
        <boxGeometry args={[0.9, 0.92, 0.08]} />
        <meshToonMaterial color="#704930" />
      </mesh>
      <mesh position={[0, 0.98, 1.78]}>
        <boxGeometry args={[1.18, 0.12, 0.12]} />
        <meshToonMaterial color="#e9c78e" />
      </mesh>
      <mesh position={[0, 0.43, 2.22]} rotation-x={-0.18}>
        <boxGeometry args={[1.05, 0.12, 1.1]} />
        <meshToonMaterial color="#bb8652" />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 1.43, 1.22, 1.76]}>
          <mesh><boxGeometry args={[0.72, 0.52, 0.08]} /><meshToonMaterial color="#704930" /></mesh>
          <mesh position={[0, 0, 0.055]}><boxGeometry args={[0.58, 0.38, 0.04]} /><meshToonMaterial color="#b9e6d0" /></mesh>
          <mesh position={[0, 0, 0.085]}><boxGeometry args={[0.08, 0.52, 0.06]} /><meshToonMaterial color="#f4dfb6" /></mesh>
        </group>
      ))}
      <mesh position={[0, 2.62, 1.6]} rotation-x={-0.15}>
        <boxGeometry args={[1.2, 0.52, 0.08]} />
        <meshToonMaterial color="#f6e5c4" />
      </mesh>
      <mesh position={[0, 2.62, 1.66]} rotation-x={-0.15}>
        <boxGeometry args={[0.98, 0.045, 0.03]} />
        <meshToonMaterial color="#9b6840" />
      </mesh>
    </group>
  )
}

function Farmer() {
  const torso = useRef(null)
  const hoe = useRef(null)
  useFrame(({ clock }) => {
    const swing = Math.sin(clock.elapsedTime * 1.8)
    torso.current.rotation.x = -0.14 + Math.max(0, swing) * 0.12
    hoe.current.rotation.x = 0.55 + swing * 0.42
  })
  return (
    <group position={[3.2, 0, -1.1]} rotation-y={-0.35}>
      <group ref={torso} position-y={0.86}>
        <Part color="#d58b45" position={[0, 0, 0]} scale={[0.35, 0.43, 0.23]} />
        <Part color="#e7bd83" position={[0, 0.61, 0.03]} scale={[0.24, 0.25, 0.23]} />
        <Part color="#a84e3e" position={[0, 0.83, 0.02]} scale={[0.34, 0.11, 0.31]} />
        <Part color="#754d35" position={[0, 0.77, -0.08]} scale={[0.34, 0.09, 0.26]} />
        {[-1, 1].map((side) => <Part key={side} color="#386f57" position={[side * 0.2, -0.59, 0]} scale={[0.14, 0.35, 0.16]} />)}
        <Part color="#e7bd83" position={[0.35, -0.1, 0.17]} scale={[0.11, 0.12, 0.12]} />
        <group ref={hoe} position={[0.37, -0.1, 0.16]}>
          <mesh position={[0, -0.3, 0]} rotation-z={-0.16}>
            <cylinderGeometry args={[0.035, 0.045, 1.15, 7]} />
            <meshToonMaterial color="#9a6a43" />
          </mesh>
          <mesh position={[0, -0.83, 0]} rotation-z={0.18}>
            <boxGeometry args={[0.5, 0.1, 0.12]} />
            <meshToonMaterial color="#8a9295" />
          </mesh>
        </group>
      </group>
    </group>
  )
}

function Garden() {
  return (
    <group position={[3.2, 0, -1.1]}>
      <mesh position={[0.8, 0.06, 0.2]} receiveShadow>
        <boxGeometry args={[5.2, 0.12, 3.5]} />
        <meshToonMaterial color="#9d704b" />
      </mesh>
      {[-1.15, -0.25, 0.65, 1.5].map((x, row) => (
        <group key={row} position={[x, 0.16, 0]}>
          {[-1, 0, 1].map((z) => <Part key={z} color={row % 2 ? '#579d51' : '#81b64f'} position={[0, 0.12, z * 0.72]} scale={[0.3, 0.22, 0.22]} />)}
        </group>
      ))}
      {Array.from({ length: 10 }, (_, i) => <mesh key={i} position={[0.8 + (i % 5) * 0.88 - 1.76, 0.18, -1.6 + Math.floor(i / 5) * 3.6]}>
        <cylinderGeometry args={[0.09, 0.12, 0.3, 7]} />
        <meshToonMaterial color="#c18b5c" />
      </mesh>)}
    </group>
  )
}

function Eggs({ farm }) {
  const positions = [[-1.6, 0.29, 0.55], [-1.25, 0.29, 0.72], [-1.42, 0.29, 0.95], [-4.3, 0.29, 0.72]]
  return positions.map(([x, y, z], i) => {
    const world = worldXZ(farm, x, z)
    return (
      <mesh key={i} position={[x, heightAt(world.x, world.z) - farm.y + y, z]} rotation-z={i % 2 ? 0.16 : -0.12} castShadow>
      <sphereGeometry args={[0.18, 10, 8]} />
      <meshToonMaterial color="#fff5d8" />
    </mesh>
    )
  })
}

export default function Farmstead({ farm }) {
  return (
    <group position={[farm.x, farm.y, farm.z]} rotation-y={farm.turn}>
      <Coop />
      <Garden />
      <Farmer />
      {[0, 1, 2, 3, 4].map((i) => <Chicken key={i} farm={farm} index={i} sitting={i === 1 || i === 4} />)}
      <Chicken farm={farm} index={5} rooster />
      <Eggs farm={farm} />
    </group>
  )
}
