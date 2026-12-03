'use client'

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt } from './terrain'
import { toon } from './toon'

const shape = new THREE.SphereGeometry(1, 12, 9)
const fur = '#383743'
const face = '#61555b'

function Part({ color, position, scale, rotation }) {
  return <mesh geometry={shape} material={toon(color)} position={position} scale={scale} rotation={rotation} castShadow />
}

/** Local +Z points into the trunk. The hands wrap around its sides. */
export default function Gorilla({ tree, facing }) {
  const body = useRef(null)
  const head = useRef(null)
  const arms = useRef([])
  const legs = useRef([])
  const root = useRef(null)
  const activity = useRef({ walk: false, elapsed: 0, duration: 12, reach: 2, side: 1 })
  useFrame((_, delta) => {
    const state = activity.current
    state.elapsed += Math.min(delta, 0.1)
    if (state.elapsed >= state.duration) {
      state.walk = Math.random() < 0.6
      state.elapsed = 0
      state.duration = state.walk ? 9 + Math.random() * 5 : 12
      state.reach = 1.2 + Math.random() * 1.1
      state.side = Math.random() < 0.5 ? -1 : 1
    }
    const progress = state.elapsed / state.duration
    const turn = 2 * Math.PI * THREE.MathUtils.smoothstep(progress, 0, 1)
    const lateral = state.walk ? state.side * state.reach * Math.sin(turn) : 0
    const outward = 0.57 * tree.size + (state.walk ? state.reach * (1 - Math.cos(turn)) : 0)
    const x = tree.x + lateral * Math.cos(facing) - outward * Math.sin(facing)
    const z = tree.z - lateral * Math.sin(facing) - outward * Math.cos(facing)
    root.current.position.set(x, heightAt(x, z), z)
    const direction = state.walk && progress < 0.96
      ? facing + Math.atan2(state.side * Math.cos(turn), -Math.sin(turn))
      : facing
    const yaw = direction - root.current.rotation.y
    root.current.rotation.y += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-7 * delta))
    const t = state.walk ? 0 : state.elapsed
    const ascent = THREE.MathUtils.smoothstep(t, 1, 5)
    const descent = THREE.MathUtils.smoothstep(t, 7, 10)
    const climb = ascent - descent
    const effort = Math.sin(Math.PI * ascent) + Math.sin(Math.PI * descent)
    const walking = state.walk ? Math.sin(Math.PI * progress) : 0
    const stride = Math.sin(state.elapsed * 5) * (effort + walking)
    const glance = Math.sin(Math.PI * THREE.MathUtils.smoothstep(t, 5, 7))
    const pull = (1 - Math.cos(t * 10)) * 0.024 * effort
    body.current.position.y = 0.53 + climb * 0.94 + pull
    body.current.position.x = stride * 0.043
    body.current.rotation.z = stride * 0.08
    head.current.rotation.y = 0.3 + 1.18 * glance
    head.current.rotation.z = -0.15 * glance
    head.current.rotation.x = -0.12 * effort
    arms.current.forEach((arm, i) => {
      arm.rotation.x = walking * 1.35 + (i ? stride : -stride) * 0.45
      legs.current[i].rotation.x = (i ? -stride : stride) * 0.32
    })
  })
  return (
    <group ref={root} position={[tree.x, tree.y, tree.z]} rotation-y={facing} scale={tree.size}>
      <group ref={body} position={[0, 0.53, 0]}>
        <Part color={fur} position={[0, 0.14, 0]} scale={[0.37, 0.46, 0.275]} />
        <Part color={fur} position={[0, 0.39, 0.02]} scale={[0.48, 0.27, 0.28]} />
        <Part color="#727581" position={[0, 0.055, -0.195]} scale={[0.235, 0.26, 0.10]} />
        <Part color="#90909b" position={[0, 0.26, -0.18]} scale={[0.32, 0.32, 0.14]} />
        <group ref={head} position={[0, 0.65, 0.055]}>
          <Part color={fur} scale={[0.25, 0.28, 0.23]} />
          <Part color={face} position={[0, -0.064, 0.17]} scale={[0.195, 0.15, 0.14]} />
          <Part color="#332d35" position={[0, -0.01, 0.277]} scale={[0.10, 0.057, 0.045]} />
          {[-1, 1].map((side) => (
            <group key={side}>
              <Part color={face} position={[side * 0.238, 0.015, 0]} scale={[0.062, 0.082, 0.049]} />
              <Part color="#302a31" position={[side * 0.266, 0.014, 0.028]} scale={[0.032, 0.046, 0.023]} />
              <Part color="#221d22" position={[side * 0.047, -0.016, 0.313]} scale={[0.024, 0.016, 0.012]} />
              <Part color="#16151a" position={[side * 0.091, 0.063, 0.208]} scale={[0.034, 0.032, 0.026]} />
              <Part color="#dcae72" position={[side * 0.092, 0.069, 0.231]} scale={[0.012, 0.012, 0.008]} />
              <Part color={face} position={[side * 0.09, 0.108, 0.185]} scale={[0.115, 0.046, 0.058]} rotation={[0, 0, side * 0.13]} />
            </group>
          ))}
        </group>
        {[-1, 1].map((side, i) => (
          <group key={side}>
            <Part color="#777a85" position={[side * 0.245, 0.39, -0.175]} scale={[0.215, 0.14, 0.105]} rotation={[0, 0, -side * 0.32]} />
            <group ref={(arm) => { arms.current[i] = arm }} position={[side * 0.35, 0.37, 0.03]}>
              <Part color={fur} position={[side * 0.04, 0.015, 0.15]} scale={[0.14, 0.15, 0.24]} />
              <Part color={fur} position={[0, 0.12, 0.32]} scale={[0.11, 0.19, 0.13]} rotation={[0.5, 0, side * 0.4]} />
              <Part color={face} position={[-side * 0.10, 0.27, 0.42]} scale={[0.105, 0.105, 0.09]} />
              <Part color={face} position={[-side * 0.155, 0.24, 0.47]} scale={[0.054, 0.051, 0.073]} rotation={[0, -side * 0.45, 0]} />
            </group>
            <group ref={(leg) => { legs.current[i] = leg }} position={[side * 0.19, -0.12, 0]}>
              <Part color={fur} position={[0, -0.14, 0.08]} scale={[0.15, 0.22, 0.17]} />
              <Part color={face} position={[0, -0.31, 0.20]} scale={[0.12, 0.09, 0.18]} />
            </group>
          </group>
        ))}
      </group>
    </group>
  )
}
