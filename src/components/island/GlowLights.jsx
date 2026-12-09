'use client'

/**
 * @file components/island/GlowLights.jsx
 * @description The warm light lamps, campfires, crystals, golden palms and treasure throw on the
 * ground around them. Decorations don't own a light each: owners have placed dozens, and every
 * light in a scene is compiled into every lit material, so past a few dozen the land's shader no
 * longer fits a phone's GPU (the ground and hills vanish) and each new one recompiled everything.
 * Instead each decoration marks a `GlowSpot`, and `GlowLights` keeps a fixed handful of point
 * lights on the spots nearest the camera. Their lights only reach a few metres, so the ones far
 * off were never noticed anyway, and the count never changes, so nothing recompiles.
 */

import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'

// How many lights follow the nearest spots, and how often (seconds) they pick again
const POOL = 6
const PICK_EVERY = 0.25

/** Every spot on the island now: `{ anchor, color, intensity, distance, pulse }`. */
const spots = new Set()

/**
 * A place a decoration glows from, where it stands in the decoration. `pulse` makes the glow
 * breathe (the crystals).
 * @param {{ position?: [number, number, number], color: string, intensity: number, distance: number, pulse?: boolean }} props
 */
export function GlowSpot({ position = [0, 0, 0], color, intensity, distance, pulse = false }) {
  const anchor = useRef(null)
  useEffect(() => {
    const spot = { anchor: anchor.current, color, intensity, distance, pulse }
    spots.add(spot)
    return () => {
      spots.delete(spot)
    }
  }, [color, intensity, distance, pulse])
  return <object3D ref={anchor} position={position} />
}

/** The pool of lights, once in the island's scene. */
export default function GlowLights() {
  const lights = useRef([])
  const state = useRef({ at: -1, picked: [], ranked: [] })

  useFrame(({ camera, clock }) => {
    const s = state.current
    const t = clock.elapsedTime
    // The clock restarts at 0 when the frame loop pauses: pick again then too
    if (t - s.at >= PICK_EVERY || t < s.at) {
      s.at = t
      s.ranked.length = 0
      for (const spot of spots) {
        if (!spot.anchor?.parent) continue
        spot.anchor.getWorldPosition(spot.world ??= spot.anchor.position.clone())
        s.ranked.push(spot)
        spot.away = spot.world.distanceToSquared(camera.position)
      }
      s.ranked.sort((a, b) => a.away - b.away)
      s.picked = s.ranked.slice(0, POOL)
    }
    lights.current.forEach((light, i) => {
      if (!light) return
      const spot = s.picked[i]
      if (!spot?.anchor?.parent) {
        light.intensity = 0
        return
      }
      // Decorations can move (dragged in the editor), so follow them every frame
      spot.anchor.getWorldPosition(light.position)
      light.color.set(spot.color)
      light.distance = spot.distance
      light.intensity = spot.pulse ? spot.intensity * (0.85 + 0.25 * Math.sin(t * 1.6)) : spot.intensity
    })
  })

  return Array.from({ length: POOL }, (_, i) => (
    <pointLight
      key={i}
      ref={(light) => {
        lights.current[i] = light
      }}
      intensity={0}
    />
  ))
}
