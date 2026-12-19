'use client'

/**
 * @file components/island/FloatingBathers.jsx
 * @description Girls in bikinis floating on their backs in the sea off the arrival beach: the
 * island's own figures (islanderFigure), in the sunbathing pose players use on the sand (hands
 * behind the head, one knee up), laid on the water and drifting in slow loops, bobbing and rocking
 * a little with the swell.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { buildIslander, islanderLook } from './islanderFigure'
import { HIP } from './Walker'
import { poseIslander } from './islanderMotion'

// Where each one floats: the middle of her loop, how far it reaches each way (metres), and where
// on it she starts
const BATHERS = [
  { seed: 'floater-mila', x: -30, z: 70, reach: [4, 2.5], phase: 0 },
  { seed: 'floater-noa', x: -10, z: 75, reach: [4, 2.5], phase: 2 },
  { seed: 'floater-luz', x: -35, z: 80, reach: [3.5, 2.2], phase: 4 },
]
// A string bikini with its tie-side bottoms, and no hat to lose in the sea
const BIKINI = 't=bikini;b=tie;a=none'
// How fast a loop goes round (radians a second), and how high the hip rides on the water
const DRIFT = 0.045
const FLOAT_Y = 0.06

function Bather({ seed, x, z, reach, phase }) {
  const body = useRef(null)
  const figure = useMemo(() => buildIslander(islanderLook(seed, 'girl', BIKINI)), [seed])
  useEffect(() => () => figure.dispose(), [figure])

  useFrame(({ clock }, delta) => {
    const time = clock.elapsedTime
    const lap = time * DRIFT + phase
    const swell = Math.sin(time * 0.9 + phase)
    if (body.current) {
      body.current.position.set(x + reach[0] * Math.cos(lap), 0.025 * swell, z + reach[1] * Math.sin(lap))
      // Head first along the loop, rocking gently side to side
      body.current.rotation.set(0, Math.atan2(-reach[0] * Math.sin(lap), reach[1] * Math.cos(lap)) + Math.PI, swell * 0.06)
    }
    poseIslander(figure, { phase: 0, amount: 0, swim: 0, time: time + phase, delta, act: null, t: Infinity, w: 0, doze: 0, lie: 1 })
  })

  return (
    <group ref={body}>
      {/* On her back round the hip, as a sunbather lies, at the water's surface */}
      <group position-y={FLOAT_Y} rotation-x={-Math.PI / 2}>
        <group position-y={-HIP}>
          <primitive object={figure.root} />
        </group>
      </group>
    </group>
  )
}

export default function FloatingBathers() {
  return BATHERS.map((bather) => <Bather key={bather.seed} {...bather} />)
}
