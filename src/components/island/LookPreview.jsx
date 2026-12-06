'use client'

/**
 * @file components/island/LookPreview.jsx
 * @description Your islander on a little turntable, for the look panel (LookEditor): the same
 * figure everyone sees, rebuilt as you pick, turning slowly so you see front, side and back. Its
 * own small canvas, only while the panel is open.
 */

import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { buildIslander, islanderLook } from './islanderFigure'

// Turns a full circle every this many seconds
const TURN_SECONDS = 9

function Turntable({ seed, gender, style, adult }) {
  const spin = useRef(null)
  const figure = useMemo(() => buildIslander(islanderLook(seed, gender, style, adult)), [seed, gender, style, adult])
  useEffect(() => () => figure.dispose(), [figure])
  useFrame((_, delta) => {
    if (spin.current) spin.current.rotation.y += (delta * Math.PI * 2) / TURN_SECONDS
  })
  return (
    <group ref={spin} rotation-y={0.5}>
      <primitive object={figure.root} />
    </group>
  )
}

/** @param {{ seed: string, gender: 'girl'|'boy', style: string|null, adult?: boolean, className?: string }} props */
export default function LookPreview({ seed, gender, style, adult = false, className }) {
  return (
    <div className={className} aria-hidden="true">
      <Canvas dpr={[1, 2]} camera={{ position: [0, 1.05, 5], fov: 28 }} gl={{ alpha: true, antialias: true }} onCreated={({ camera }) => camera.lookAt(0, 0.95, 0)}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[2.5, 4, 3]} intensity={1.5} />
        <Turntable seed={seed} gender={gender} style={style} adult={adult} />
      </Canvas>
    </div>
  )
}
