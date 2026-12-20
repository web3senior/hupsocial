'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GlowSpot } from './GlowLights'
import { NameTag } from './Walker'
import { buildPortal } from './portalModel'
import { heightAt, PORTAL_REACH, WORLD_PORTAL } from './terrain'
import { toon } from './toon'
import { visitorDistance, visitorPosition } from './visitor'

const { x, z, facing } = WORLD_PORTAL
const base = heightAt(x, z)
const MOTES = 38

// Keep the spiral in local metres. The bright edge follows the stone opening
// even along the straight sides and sill, independently of the circular waves.
const vertexShader = /* glsl */ `
  varying vec2 local;
  void main() {
    local = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const fragmentShader = /* glsl */ `
  uniform float seconds;
  varying vec2 local;
  void main() {
    vec2 p = (local - vec2(0.0, 1.73)) * vec2(0.96, 0.81);
    float r = length(p);
    float a = atan(p.y, p.x + 0.00001);
    float phase = a + 9.0 * r - seconds * 1.5 + 0.18 * sin(3.0 * a + seconds);
    float spiral = 0.5 + 0.5 * cos(phase);
    float foam = pow(spiral, 8.0) * (1.0 - smoothstep(0.4, 1.25, r));
    float ripple = 0.5 + 0.5 * sin(3.0 * a + 21.0 * r - seconds * 2.1);
    float edge = min(local.y - 0.45, 1.16 - length(vec2(local.x, max(local.y - 1.95, 0.0))));
    vec3 blue = mix(vec3(0.005, 0.035, 0.38), vec3(0.0, 0.41, 1.0), spiral * 0.75 + ripple * 0.25);
    blue += vec3(0.04, 0.65, 0.9) * (foam + exp(-max(edge, 0.0) * 10.0));
    blue = mix(blue, vec3(0.67, 1.0, 1.0), 1.0 - smoothstep(0.0, 0.19, r));
    gl_FragColor = vec4(blue, 1.0);
    #include <colorspace_fragment>
  }
`

export default function WorldPortal({ onNear, onOpen }) {
  const arch = useMemo(() => buildPortal(), [])
  const vortex = useRef(null)
  const uniforms = useMemo(() => ({ seconds: { value: 0 } }), [])
  const particles = useMemo(() => new Float32Array(MOTES * 3), [])
  const dust = useRef(null)
  const runes = useRef(null)
  const nearby = useRef(false)
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useEffect(() => () => {
    for (const geometry of Object.values(arch)) geometry.dispose()
  }, [arch])

  useFrame(({ scene, clock, camera }) => {
    const time = clock.elapsedTime
    const near = visitorDistance(visitorPosition(scene, time), x, z) <= PORTAL_REACH
    if (near !== nearby.current) {
      nearby.current = near
      onNear(near)
    }
    const t = reduced.matches ? 0 : time
    vortex.current.uniforms.seconds.value = t
    runes.current.material.opacity = 0.85 + 0.15 * Math.sin(2 * t)
    const points = dust.current
    points.visible = !reduced.matches && visitorDistance(camera.position, x, z) < 38
    if (!points.visible) return
    const positions = points.geometry.attributes.position
    for (let i = 0; i < MOTES; i++) {
      const rise = (i * 0.618 + t * (0.18 + (i % 5) * 0.02)) % 1
      const angle = 2.4 * i + 2.6 * rise
      positions.setXYZ(i, Math.cos(angle) * (1.45 - rise * 0.55), 0.4 + rise * 3.1, 0.6 + Math.sin(angle) * 0.43)
    }
    positions.needsUpdate = true
  })

  const tap = (event) => {
    if (event.delta > 8) return
    event.stopPropagation()
    onOpen()
  }

  return (
    <group name="World Portal" position={[x, base, z]} rotation-y={facing} onClick={onOpen ? tap : undefined}>
      <mesh geometry={arch.frame} material={toon('#ffffff', { vertexColors: true, snow: true })} castShadow receiveShadow />
      <mesh geometry={arch.runes} ref={runes}>
        <meshBasicMaterial vertexColors transparent toneMapped={false} />
      </mesh>
      <mesh geometry={arch.window}>
        <shaderMaterial ref={vortex} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} side={THREE.DoubleSide} />
      </mesh>
      <points ref={dust}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#a8ffff" size={0.046} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <GlowSpot position={[0, 1.35, 0.76]} color="#36cdff" intensity={3.5} distance={4.5} halo={3.4} />
      {onOpen && (
        <group position-y={4.4} scale={2.4}>
          <NameTag name="World Portal" y={0} />
        </group>
      )}
    </group>
  )
}
