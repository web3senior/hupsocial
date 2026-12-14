'use client'

/**
 * @file components/island/IslandNeeds.jsx
 * @description Food and water in the scene (config/islandNeeds.js): NeedsWatch says whether you
 * stand by drinkable water (the waterfall's pool or its stream) or a palm you can shake for a
 * coconut. Food and water themselves are the HUD's resource cards (IslandHud)
 */

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { PALM_REACH, WATER_REACH } from '@/config/islandNeeds'
import { FALLS, STREAM_WIDTH, islandProps, streamDistance } from './terrain'

// The waterfall's pool, as wide as the solid ring terrain keeps walkers out of
const POOL_RADIUS = 4.25 * FALLS.scale

/** What you can take from where you stand: 'water', 'palm', or null. */
export function sourceAt(x, z) {
  if (Math.hypot(x - FALLS.x, z - FALLS.z) <= POOL_RADIUS + WATER_REACH) return 'water'
  if (streamDistance(x, z) <= STREAM_WIDTH / 2 + WATER_REACH) return 'water'
  const { palms, sandbankPalms } = islandProps()
  const nearPalm = (palm) => Math.hypot(x - palm.x, z - palm.z) <= PALM_REACH * (palm.size ?? 1)
  if (palms.some(nearPalm) || sandbankPalms.some(nearPalm)) return 'palm'
  return null
}

/** In the scene: reports 'water', 'palm' or null as you walk, a few times a second. */
export function NeedsWatch({ onNear }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.25) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = sourceAt(visitor.position.x, visitor.position.z)
    if (here !== last.current.here) {
      last.current.here = here
      onNear(here)
    }
  })
  return null
}
