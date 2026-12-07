'use client'

/**
 * @file components/island/LighthouseBeam.jsx
 * @description The lighthouse's light after dark: a beam that swings from one spot to the next (a
 * mini island nearby, a stretch of the main island's shore, or open sea), lingers a few seconds on
 * each and moves on, never the same order twice. A real spotlight goes with it, so whatever it
 * lands on is lit (the toon materials take it in), and a soft halo glows round the lamp. It all
 * fades in with the night and out with the day. Placed inside the lighthouse's group: `lamp` is the
 * lamp's height there, `at` the lighthouse's place in the world.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PLOTS, heightAt } from './terrain'
import { SKY_UNIFORMS } from './daylight'

// How far the light reaches for something to land on
const REACH = 105
// The beam's half-angle, and the light's (a little wider, with a soft edge)
const BEAM_ANGLE = 0.07
const LIGHT_ANGLE = 0.1
// Seconds to swing between spots, and how long it lingers on one (least and most)
const SWING_S = 2.2
const LINGER_MIN = 2
const LINGER_MAX = 4.5
const LIGHT_COLOR = '#fff1b8'
const LIGHT_INTENSITY = 3.5

/** The spots the light can land on, relative to the lighthouse: islands, shore and sea. */
function landingSpots(at) {
  const spots = []
  for (const plot of PLOTS) {
    if (Math.hypot(plot.x - at.x, plot.z - at.z) < REACH) spots.push(new THREE.Vector3(plot.x - at.x, plot.y - at.y, plot.z - at.z))
  }
  // Points of the main island and the sea, round the arc that faces the lighthouse
  const toward = Math.atan2(-at.z, -at.x)
  for (let k = -4; k <= 4; k++) {
    const angle = toward + k * 0.22
    for (const distance of [45, 70, 95]) {
      const x = at.x + Math.cos(angle) * distance
      const z = at.z + Math.sin(angle) * distance
      spots.push(new THREE.Vector3(x - at.x, Math.max(0, heightAt(x, z)) - at.y, z - at.z))
    }
  }
  return spots
}

const BEAM_VERTEX = /* glsl */ `
  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  void main() {
    vAlong = -position.y;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = view.xyz;
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * view;
  }
`

// Brightest at the lamp and fading along its length; soft at its edges, where you see through less of it
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uNight;
  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  void main() {
    float facing = abs(dot(normalize(vViewNormal), normalize(-vViewPosition)));
    float strength = pow(1.0 - vAlong, 1.4) * pow(facing, 1.6) * 0.42 * uNight;
    gl_FragColor = vec4(uColor * strength, 1.0);
  }
`

/** A soft round glow, for the halo. */
function haloTexture() {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  const glow = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  glow.addColorStop(0, 'rgba(255, 244, 200, 1)')
  glow.addColorStop(0.35, 'rgba(255, 230, 150, 0.45)')
  glow.addColorStop(1, 'rgba(255, 220, 120, 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

const DOWN = new THREE.Vector3(0, -1, 0)
const REACH_VECTOR = new THREE.Vector3()

/** @param {{ at: {x: number, y: number, z: number}, lamp: number }} props */
export default function LighthouseBeam({ at, lamp }) {
  const beam = useRef(null)
  const light = useRef(null)
  const halo = useRef(null)
  const spots = useMemo(() => landingSpots(at), [at])
  const target = useMemo(() => new THREE.Object3D(), [])
  const parts = useMemo(() => {
    const cone = new THREE.ConeGeometry(1, 1, 32, 1, true)
    // Tip at the lamp, opening downward along -y
    cone.translate(0, -0.5, 0)
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(LIGHT_COLOR) }, uNight: { value: 0 } },
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const haloMaterial = new THREE.SpriteMaterial({ map: haloTexture(), color: LIGHT_COLOR, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
    return { cone, material, haloMaterial }
  }, [])
  useEffect(
    () => () => {
      parts.cone.dispose()
      parts.material.dispose()
      parts.haloMaterial.map.dispose()
      parts.haloMaterial.dispose()
    },
    [parts],
  )

  // Where the light points now, and where it is swinging from and to
  const swing = useRef(null)
  useFrame((frame) => {
    const time = frame.clock.elapsedTime
    if (!swing.current) {
      const first = spots[0]
      swing.current = { from: first.clone(), to: first.clone(), started: -SWING_S, holdUntil: time + LINGER_MIN, aim: first.clone() }
    }
    const state = swing.current
    // Lingered long enough: on to another spot, never the one it is on
    if (time >= state.holdUntil) {
      let next = spots[Math.floor(Math.random() * spots.length)]
      if (next.equals(state.to) && spots.length > 1) next = spots[(spots.indexOf(next) + 1) % spots.length]
      state.from.copy(state.aim)
      state.to.copy(next)
      state.started = time
      state.holdUntil = time + SWING_S + LINGER_MIN + Math.random() * (LINGER_MAX - LINGER_MIN)
    }
    const t = Math.min(1, (time - state.started) / SWING_S)
    const eased = t * t * (3 - 2 * t)
    state.aim.lerpVectors(state.from, state.to, eased)

    const night = SKY_UNIFORMS.uNight.value
    const reach = REACH_VECTOR.copy(state.aim)
    reach.y -= lamp
    const length = reach.length()
    if (beam.current) {
      beam.current.quaternion.setFromUnitVectors(DOWN, reach.divideScalar(length))
      const spread = Math.tan(BEAM_ANGLE) * length
      beam.current.scale.set(spread, length, spread)
      beam.current.visible = night > 0.02
      beam.current.material.uniforms.uNight.value = night
    }
    if (light.current) {
      light.current.target.position.copy(state.aim)
      light.current.intensity = LIGHT_INTENSITY * night
    }
    if (halo.current) {
      halo.current.material.opacity = night
      halo.current.visible = night > 0.02
    }
  })

  return (
    <>
      <primitive object={target} />
      <mesh ref={beam} geometry={parts.cone} material={parts.material} position-y={lamp} renderOrder={3} frustumCulled={false} />
      <spotLight ref={light} position={[0, lamp, 0]} target={target} color={LIGHT_COLOR} angle={LIGHT_ANGLE} penumbra={0.55} decay={0} intensity={0} />
      <sprite ref={halo} material={parts.haloMaterial} position-y={lamp} scale={5} />
    </>
  )
}
