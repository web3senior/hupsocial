'use client'

/**
 * @file components/island/DecorObject.jsx
 * @description One object on an island, in the toon look: starter kit items (config/islandDecor)
 * built from simple shapes with ink outlines, or from propBuilders. `onPointerDown` lets the
 * editor pick an object up.
 */

import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { findStarter } from '@/config/islandDecor'
import { buildGlobeProp, disposeGlobeProp } from './propKit'
import { PALETTE, outline, toon } from './toon'

// --- Shapes, shared by every copy ---

let shapes = null
const shape = () => {
  shapes ??= {
    trunk: new THREE.CylinderGeometry(0.2, 0.26, 0.95, 10),
    frond: (() => {
      const frond = new THREE.SphereGeometry(1, 14, 8)
      frond.scale(0.42, 0.11, 1.45)
      return frond
    })(),
    ball: new THREE.SphereGeometry(1, 18, 12),
    rock: new THREE.SphereGeometry(1, 10, 8),
    pole: new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8),
    canopy: new THREE.ConeGeometry(1.8, 0.75, 16, 1, true),
    box: new THREE.BoxGeometry(1, 1, 1),
    cylinder: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.ConeGeometry(1, 1, 16),
    log: new THREE.CylinderGeometry(0.12, 0.12, 1, 8),
    flame: new THREE.ConeGeometry(0.3, 0.75, 10),
    crystal: new THREE.ConeGeometry(1, 1, 6),
    board: (() => {
      const board = new THREE.SphereGeometry(1, 20, 10)
      board.scale(0.32, 0.06, 1.1)
      return board
    })(),
  }
  return shapes
}

/** A toon shape with its outline. */
function Bit({ geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1, line = true, emissive = null }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={toon(color, emissive ? { emissive } : {})} castShadow receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * A toon prop (a sunbather, a flamingo…) from components/island/propBuilders, in island metres.
 * Its animators, if any, run each frame.
 */
export function GlobeProp({ type, variant = 0, umbrella = false, seed = 1 }) {
  const built = useMemo(() => buildGlobeProp(type, { variant, umbrella, seed }), [type, variant, umbrella, seed])
  useEffect(() => () => built && disposeGlobeProp(built.object), [built])
  useFrame(({ clock }, delta) => {
    if (built?.animators.length) for (const animate of built.animators) animate(clock.elapsedTime, delta)
  })
  if (!built) return null
  return <primitive object={built.object} />
}

/** The starter kit, drawn from shapes (or propBuilders). Each is built standing on y = 0. */
function Starter({ id }) {
  const s = shape()
  const globe = findStarter(id)?.globe
  if (globe) return <GlobeProp type={globe.type} variant={globe.variant} umbrella={globe.umbrella} />
  switch (id) {
    case 'palm':
      return (
        <>
          {Array.from({ length: 6 }, (_, i) => (
            <Bit key={i} geometry={s.trunk} color={i % 2 ? PALETTE.trunkDark : PALETTE.trunk} position={[i * 0.06, 0.47 + i * 0.9, 0]} rotation={[0, 0, -0.06 * i]} scale={1 - i * 0.04} />
          ))}
          {Array.from({ length: 7 }, (_, i) => {
            const around = (i / 7) * Math.PI * 2
            return <Bit key={`f${i}`} geometry={s.frond} color={PALETTE.foliage} position={[0.36 + Math.sin(around) * 1.2, 5.3, Math.cos(around) * 1.2]} rotation={[0.5, around, 0]} />
          })}
        </>
      )
    case 'bush':
      return (
        <>
          <Bit geometry={s.ball} color={PALETTE.meadow} position={[0, 0.8, 0]} scale={0.95} />
          <Bit geometry={s.ball} color={PALETTE.foliageDark} position={[0.6, 0.55, 0.2]} scale={0.6} />
          <Bit geometry={s.ball} color={PALETTE.meadow} position={[-0.5, 0.5, -0.2]} scale={0.55} />
        </>
      )
    case 'flowers':
      return (
        <>
          <Bit geometry={s.cylinder} color={PALETTE.woodDark} position={[0, 0.15, 0]} scale={[0.8, 0.3, 0.8]} />
          <Bit geometry={s.ball} color={PALETTE.foliageDark} position={[0, 0.35, 0]} scale={[0.7, 0.25, 0.7]} line={false} />
          {['#ff7b9b', '#ffd166', '#ffffff', '#a98bff', '#ff9c6b'].map((color, i) => {
            const around = (i / 5) * Math.PI * 2
            return <Bit key={color} geometry={s.ball} color={color} position={[Math.cos(around) * 0.42, 0.55, Math.sin(around) * 0.42]} scale={0.14} />
          })}
        </>
      )
    case 'rock':
      return <Bit geometry={s.rock} color={PALETTE.rock} position={[0, 0.3, 0]} scale={[0.8, 0.5, 0.65]} />
    case 'umbrella':
      return (
        <>
          <Bit geometry={s.pole} color="#f6f2ea" position={[0, 1.3, 0]} />
          <Bit geometry={s.canopy} color="#ff7b8b" position={[0, 2.6, 0]} />
          <Bit geometry={s.ball} color="#ffffff" position={[0, 3, 0]} scale={0.12} />
        </>
      )
    case 'lounger':
      return (
        <>
          <Bit geometry={s.box} color="#ffffff" position={[0, 0.35, 0.2]} scale={[0.8, 0.1, 1.6]} />
          <Bit geometry={s.box} color="#ffffff" position={[0, 0.65, -0.75]} rotation={[0.6, 0, 0]} scale={[0.8, 0.1, 0.7]} />
          <Bit geometry={s.box} color="#5fc8ff" position={[0, 0.42, 0.2]} scale={[0.7, 0.05, 1.5]} line={false} />
          {[-0.35, 0.35].map((x) => [-0.4, 0.8].map((z) => <Bit key={`${x}${z}`} geometry={s.box} color={PALETTE.woodDark} position={[x, 0.15, z]} scale={[0.06, 0.3, 0.06]} line={false} />))}
        </>
      )
    case 'towel':
      return (
        <>
          <Bit geometry={s.box} color="#ffb347" position={[0, 0.03, 0]} scale={[0.95, 0.05, 1.9]} />
          <Bit geometry={s.box} color="#ffffff" position={[0, 0.06, 0]} scale={[0.95, 0.01, 0.3]} line={false} />
        </>
      )
    case 'campfire':
      return (
        <>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const around = (i / 6) * Math.PI * 2
            return <Bit key={i} geometry={s.rock} color={PALETTE.rock} position={[Math.cos(around) * 0.6, 0.1, Math.sin(around) * 0.6]} scale={0.18} />
          })}
          {[0, 1, 2].map((i) => <Bit key={`l${i}`} geometry={s.log} color={PALETTE.trunkDark} position={[0, 0.15, 0]} rotation={[Math.PI / 2, (i / 3) * Math.PI, 0]} />)}
          <Bit geometry={s.flame} color="#ffb347" position={[0, 0.5, 0]} emissive="#ff8a3a" line={false} />
          <Bit geometry={s.flame} color="#fff3b0" position={[0, 0.45, 0]} scale={0.55} emissive="#ffd84a" line={false} />
          <pointLight position={[0, 1, 0]} color="#ffb060" intensity={4} distance={6} />
        </>
      )
    case 'torch':
      return (
        <>
          <Bit geometry={s.log} color={PALETTE.trunk} position={[0, 0.9, 0]} scale={[0.8, 1.8, 0.8]} />
          <Bit geometry={s.cylinder} color="#eab25c" position={[0, 1.85, 0]} scale={[0.14, 0.25, 0.14]} />
          <Bit geometry={s.flame} color="#ffb347" position={[0, 2.2, 0]} scale={0.6} emissive="#ff8a3a" line={false} />
        </>
      )
    case 'surfboard':
      return <Bit geometry={s.board} color="#5fc8ff" position={[0, 1.05, 0]} rotation={[Math.PI / 2 - 0.15, 0, 0]} />
    case 'ball':
      return <Bit geometry={s.ball} color="#ff6b8b" position={[0, 0.42, 0]} scale={0.42} />
    case 'sandcastle':
      return (
        <>
          <Bit geometry={s.cylinder} color={PALETTE.sandDark} position={[0, 0.3, 0]} scale={[0.7, 0.6, 0.7]} />
          {[0, 1, 2, 3].map((i) => {
            const around = (i / 4) * Math.PI * 2 + Math.PI / 4
            return <Bit key={i} geometry={s.cylinder} color={PALETTE.sandDark} position={[Math.cos(around) * 0.6, 0.45, Math.sin(around) * 0.6]} scale={[0.22, 0.9, 0.22]} />
          })}
          <Bit geometry={s.cone} color={PALETTE.sandDark} position={[0, 0.9, 0]} scale={[0.4, 0.5, 0.4]} />
          <Bit geometry={s.box} color="#ff6b7a" position={[0.1, 1.35, 0]} scale={[0.25, 0.15, 0.02]} line={false} />
        </>
      )
    case 'fence':
      return (
        <>
          {[-1, -0.33, 0.33, 1].map((x) => <Bit key={x} geometry={s.box} color={PALETTE.wood} position={[x, 0.45, 0]} scale={[0.14, 0.9, 0.14]} />)}
          {[0.3, 0.65].map((y) => <Bit key={y} geometry={s.box} color={PALETTE.woodDark} position={[0, y, 0]} scale={[2.2, 0.1, 0.08]} />)}
        </>
      )
    case 'table':
      return (
        <>
          <Bit geometry={s.box} color={PALETTE.wood} position={[0, 0.75, 0]} scale={[1.8, 0.1, 0.9]} />
          {[-0.75, 0.75].map((x) => <Bit key={x} geometry={s.box} color={PALETTE.woodDark} position={[x, 0.37, 0]} scale={[0.1, 0.75, 0.7]} />)}
          {[-0.75, 0.75].map((z) => <Bit key={`b${z}`} geometry={s.box} color={PALETTE.wood} position={[0, 0.42, z]} scale={[1.8, 0.08, 0.3]} />)}
        </>
      )
    case 'lamp':
      return (
        <>
          <Bit geometry={s.log} color={PALETTE.woodDark} position={[0, 1.1, 0]} scale={[0.7, 2.2, 0.7]} />
          <Bit geometry={s.box} color="#fff3b0" position={[0, 2.35, 0]} scale={0.35} emissive="#ffd84a" />
          <Bit geometry={s.cone} color="#ff7b8b" position={[0, 2.7, 0]} scale={[0.32, 0.3, 0.32]} />
          <pointLight position={[0, 2.3, 0]} color="#ffe2a0" intensity={3} distance={7} />
        </>
      )
    case 'hut':
      return (
        <>
          <Bit geometry={s.box} color={PALETTE.woodDark} position={[0, 0.15, 0]} scale={[3.2, 0.3, 2.8]} />
          <Bit geometry={s.box} color="#f3d9ae" position={[0, 1.3, 0]} scale={[2.9, 2, 2.5]} />
          <Bit geometry={s.cone} color="#eab25c" position={[0, 3, 0]} rotation={[0, Math.PI / 4, 0]} scale={[2.7, 1.5, 2.7]} />
          <Bit geometry={s.box} color={PALETTE.woodDark} position={[0, 1, 1.26]} scale={[0.8, 1.5, 0.05]} line={false} />
        </>
      )
    // Legendary finds from digging (config/islandDig): nobody can buy these
    case 'golden-palm':
      return (
        <>
          {Array.from({ length: 6 }, (_, i) => (
            <Bit key={i} geometry={s.trunk} color={i % 2 ? '#c9932e' : '#e6b84a'} position={[i * 0.06, 0.47 + i * 0.9, 0]} rotation={[0, 0, -0.06 * i]} scale={1 - i * 0.04} emissive="#5a3a08" />
          ))}
          {Array.from({ length: 7 }, (_, i) => {
            const around = (i / 7) * Math.PI * 2
            return <Bit key={`f${i}`} geometry={s.frond} color="#ffd84a" position={[0.36 + Math.sin(around) * 1.2, 5.3, Math.cos(around) * 1.2]} rotation={[0.5, around, 0]} emissive="#8a6a10" />
          })}
          <pointLight position={[0.3, 5, 0]} color="#ffe08a" intensity={2} distance={6} />
        </>
      )
    case 'treasure-pile':
      return (
        <>
          {/* An open chest spilling gold, with gems on the heap */}
          <Bit geometry={s.box} color="#8a5a33" position={[0, 0.35, -0.15]} scale={[1.1, 0.7, 0.7]} />
          <Bit geometry={s.box} color="#e6b84a" position={[0, 0.36, 0.21]} scale={[1.12, 0.12, 0.05]} line={false} />
          <Bit geometry={s.box} color="#8a5a33" position={[0, 0.95, -0.55]} rotation={[-1.1, 0, 0]} scale={[1.1, 0.12, 0.7]} />
          {[[0, 0.72, -0.15, 0.42], [-0.45, 0.18, 0.35, 0.32], [0.4, 0.15, 0.4, 0.28], [0.05, 0.12, 0.6, 0.25], [-0.15, 0.25, 0.25, 0.3]].map(([x, y, z, r], i) => (
            <Bit key={i} geometry={s.ball} color="#ffd84a" position={[x, y, z]} scale={[r, r * 0.55, r]} emissive="#7a5a10" />
          ))}
          <Bit geometry={s.cone} color="#ff5c8a" position={[-0.2, 0.92, -0.05]} scale={[0.1, 0.18, 0.1]} emissive="#7a1030" line={false} />
          <Bit geometry={s.cone} color="#62d2f2" position={[0.25, 0.88, -0.2]} scale={[0.09, 0.16, 0.09]} emissive="#105a7a" line={false} />
          <pointLight position={[0, 1, 0.2]} color="#ffe08a" intensity={1.5} distance={4} />
        </>
      )
    case 'crystal-cluster':
      return (
        <>
          <Bit geometry={s.rock} color="#b8adc8" position={[0, 0.2, 0]} scale={[0.75, 0.3, 0.6]} />
          {[[0, 0.9, 0, 0, 0.22, 1.2, '#b98bff'], [0.32, 0.65, 0.1, -0.35, 0.15, 0.8, '#62d2f2'], [-0.3, 0.6, -0.05, 0.4, 0.16, 0.75, '#ff9cc2'], [0.1, 0.55, 0.32, 0.3, 0.13, 0.6, '#b98bff'], [-0.12, 0.5, -0.3, -0.3, 0.12, 0.55, '#62d2f2']].map(([x, y, z, tilt, r, h, color], i) => (
            <Bit key={i} geometry={s.crystal} color={color} position={[x, y, z]} rotation={[tilt * 0.6, i, tilt]} scale={[r, h, r]} emissive={color} />
          ))}
          <pointLight position={[0, 1.1, 0]} color="#c9a8ff" intensity={2} distance={5} />
        </>
      )
    default:
      return <Bit geometry={s.box} color="#c4b8cc" position={[0, 0.4, 0]} scale={0.8} />
  }
}

/**
 * @param {{ item: string, x: number, z: number, y: number, rotation: number, scale: number }} props.object
 */
export default function DecorObject({ object, selected = false, onPointerDown }) {
  return (
    <group position={[object.x, object.y, object.z]} rotation-y={object.rotation} scale={object.scale} onPointerDown={onPointerDown}>
      <Starter id={object.item} />
      {selected && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.05}>
          <ringGeometry args={[1.05, 1.25, 32]} />
          <meshBasicMaterial color="#d9487a" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}
