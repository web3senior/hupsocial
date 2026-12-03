'use client'

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { GlobeProp } from './DecorObject'
import { heightAt } from './terrain'

function BeachWalker({ x, z, phase, type, variant }) {
  const body = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const angle = t * 0.36 + phase
    const px = x + 2.7 * Math.cos(angle)
    const pz = z + 1.3 * Math.sin(angle)
    body.current.position.set(px, heightAt(px, pz), pz)
    body.current.rotation.y = Math.atan2(-2.7 * Math.sin(angle), 1.3 * Math.cos(angle))
  })
  return (
    <group ref={body}>
      <GlobeProp type={type} variant={variant} seed={phase} />
    </group>
  )
}

export default function BeachWalkers() {
  return (
    <>
      <BeachWalker x={-4} z={56} phase={0} type="beachWoman" variant={1} />
      <BeachWalker x={10} z={49} phase={2} type="beachMan" variant={0} />
      <BeachWalker x={31} z={49} phase={3} type="beachWoman" variant={0} />
      <BeachWalker x={-50} z={57} phase={4} type="beachMan" variant={2} />
    </>
  )
}
