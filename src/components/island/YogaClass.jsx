'use client'

/**
 * @file components/island/YogaClass.jsx
 * @description Three girls doing yoga on the beach up from the real estate office: their mats side by
 * side along the shore, facing the sea, each of them at her own point in the same practice
 * (yogaPoses: sun salutation, downward and upward dog, warrior, tree, child's pose, a quiet sit), so
 * there is always more than one pose to see. Each mat follows the slope of the sand under it. Where
 * they are (terrain YOGA) is solid (terrain SOLIDS), so visitors, beach-goers and Coco walk round
 * the mats, not across, and no dig spot lands on them. Girls far from the camera are neither drawn
 * nor animated.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { buildGlobeProp, disposeGlobeProp } from './propKit'
import { YOGA, heightAt } from './terrain'

// Facing straight out to sea (a bearing: (sin f, cos f) is ahead)
const FACING = (() => {
  const angle = Math.atan2(YOGA.z, YOGA.x)
  return Math.atan2(Math.cos(angle), Math.sin(angle))
})()
// From one mat's middle to the next, along the shore
const GAP = 1.05
// A mat's length and width, in metres
const LENGTH = 1.83
const WIDTH = 0.62
// Beyond this from the camera a girl is too small to matter
const FAR = 70
// Where in the practice each girl is when the page opens, in seconds: picked for the practice as it
// stands (yogaPoses FLOW) so that two of them share a pose only a moment now and then, and never are
// all three just standing
const STARTS = [0, 13.5, 100.5]

/** The three mats: where each lies, how it tips with the sand, who's on it and where she is in her practice. */
const MATS = [-1, 0, 1].map((k, i) => {
  const ahead = { x: Math.sin(FACING), z: Math.cos(FACING) }
  const across = { x: Math.cos(FACING), z: -Math.sin(FACING) }
  const x = YOGA.x + across.x * k * GAP
  const z = YOGA.z + across.z * k * GAP
  const at = (sideways, forward) => heightAt(x + across.x * sideways + ahead.x * forward, z + across.z * sideways + ahead.z * forward)
  return {
    x,
    z,
    // A touch into the sand, so no edge floats
    y: heightAt(x, z) - 0.005,
    pitch: Math.atan2(at(0, -LENGTH / 2) - at(0, LENGTH / 2), LENGTH),
    roll: Math.atan2(at(WIDTH / 2, 0) - at(-WIDTH / 2, 0), WIDTH),
    variant: i,
    seed: 41 + i,
    start: STARTS[i],
  }
})

function YogaMat({ mat }) {
  const built = useMemo(() => buildGlobeProp('yogaGirl', { variant: mat.variant, seed: mat.seed }), [mat])
  useEffect(() => () => built && disposeGlobeProp(built.object), [built])
  const group = useRef(null)

  useFrame(({ camera, clock }, delta) => {
    const g = group.current
    if (!g || !built) return
    const near = camera.position.distanceToSquared(g.position) < FAR * FAR
    g.visible = near
    if (near) for (const animate of built.animators) animate(clock.elapsedTime + mat.start, delta)
  })

  if (!built) return null
  return (
    <group ref={group} position={[mat.x, mat.y, mat.z]} rotation-y={FACING}>
      <group rotation={[mat.pitch, 0, mat.roll]}>
        <primitive object={built.object} />
      </group>
    </group>
  )
}

export default function YogaClass() {
  return MATS.map((mat) => <YogaMat key={mat.seed} mat={mat} />)
}
