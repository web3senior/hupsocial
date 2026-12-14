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
 *
 * A light stays with its spot and fades rather than jumping: when a spot drops out of the nearest
 * handful its glow dims away in its own light, and only then does that light move on to the spot
 * that replaced it. Spots in view come before ones behind the camera, and a spot that already
 * holds a light keeps it against a near tie, so walking past a row of lamps never flickers.
 *
 * The pool only lights the ground. What makes a decoration itself look lit is its halo: a soft
 * additive sprite every spot draws, always on and lit by nothing, so two identical lamps or
 * treasure piles glow alike whichever of them holds a light right now.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

// How many lights follow the nearest spots, and how often (seconds) they pick again
const POOL = 6
const PICK_EVERY = 0.5
// Glow level change per second: a full fade in or out takes over a second, so a light moving on
// is a slow dimming and brightening, never a blink (fast swaps hurt to look at)
const FADE = 0.8
// A spot holding a light ranks as if it were this much nearer (squared distance), so a near tie
// with a newcomer never trades the light back and forth
const HOLD_BONUS = 0.4
// A spot behind the camera ranks as if it were this much farther (squared distance): only a
// little, so turning the camera doesn't send every light off to other spots and back
const OUT_OF_VIEW = 3
// How strong a halo is at its centre
const HALO_OPACITY = 0.55

/** Every spot on the island now: `{ anchor, color, intensity, distance, pulse }`. */
const spots = new Set()

// --- Halo ---

// One soft round fade, shared by every halo; drawn on the first halo, never on the server
let haloTexture = null
const haloMaterials = new Map()

const haloMaterialFor = (color) => {
  if (!haloTexture) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    const fade = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    fade.addColorStop(0, 'rgba(255,255,255,1)')
    fade.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    fade.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = fade
    context.fillRect(0, 0, 64, 64)
    haloTexture = new THREE.CanvasTexture(canvas)
    haloTexture.colorSpace = THREE.SRGBColorSpace
  }
  if (!haloMaterials.has(color)) {
    haloMaterials.set(
      color,
      new THREE.SpriteMaterial({ map: haloTexture, color, transparent: true, opacity: HALO_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    )
  }
  return haloMaterials.get(color)
}

// A breathing halo needs its own material, since the opacity changes; a steady one shares
export function Halo({ position, color, size, pulse }) {
  const material = useMemo(() => (pulse ? haloMaterialFor(color).clone() : haloMaterialFor(color)), [color, pulse])
  useEffect(() => () => pulse && material.dispose(), [material, pulse])
  useFrame(({ clock }) => {
    if (pulse) material.opacity = HALO_OPACITY * (0.8 + 0.3 * Math.sin(clock.elapsedTime * 1.6))
  })
  return <sprite position={position} scale={size} material={material} renderOrder={1} />
}

/**
 * A place a decoration glows from, where it stands in the decoration. `pulse` makes the glow
 * breathe (the crystals). `halo` is the width (metres) of the glow drawn on the decoration
 * itself, at `haloAt` when that differs from where the light sits.
 * @param {{ position?: [number, number, number], color: string, intensity: number, distance: number, pulse?: boolean, halo?: number, haloAt?: [number, number, number] }} props
 */
export function GlowSpot({ position = [0, 0, 0], color, intensity, distance, pulse = false, halo = 0, haloAt = null }) {
  const anchor = useRef(null)
  useEffect(() => {
    const spot = { anchor: anchor.current, color, intensity, distance, pulse }
    spots.add(spot)
    return () => {
      spots.delete(spot)
    }
  }, [color, intensity, distance, pulse])
  return (
    <>
      <object3D ref={anchor} position={position} />
      {halo > 0 && <Halo position={haloAt ?? position} color={color} size={halo} pulse={pulse} />}
    </>
  )
}

const live = (spot) => Boolean(spot?.anchor?.parent) && spots.has(spot)

/** The pool of lights, once in the island's scene. */
export default function GlowLights() {
  const lights = useRef([])
  const state = useRef({
    at: -1,
    wanted: new Set(),
    ranked: [],
    // One per light: the spot it serves and how bright its glow is right now (0 to 1)
    slots: Array.from({ length: POOL }, () => ({ spot: null, level: 0 })),
    frustum: new THREE.Frustum(),
    matrix: new THREE.Matrix4(),
    sphere: new THREE.Sphere(),
  })

  useFrame(({ camera, clock }, delta) => {
    const s = state.current
    const t = clock.elapsedTime

    // The clock restarts at 0 when the frame loop pauses: pick again then too
    if (t - s.at >= PICK_EVERY || t < s.at) {
      s.at = t
      s.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      s.frustum.setFromProjectionMatrix(s.matrix)
      const held = new Set(s.slots.map((slot) => slot.spot))

      s.ranked.length = 0
      for (const spot of spots) {
        if (!spot.anchor?.parent) continue
        spot.anchor.getWorldPosition(spot.world ??= spot.anchor.position.clone())
        s.sphere.set(spot.world, spot.distance)
        let away = spot.world.distanceToSquared(camera.position)
        if (!s.frustum.intersectsSphere(s.sphere)) away = away * OUT_OF_VIEW + 1
        if (held.has(spot)) away *= HOLD_BONUS
        spot.away = away
        s.ranked.push(spot)
      }
      s.ranked.sort((a, b) => a.away - b.away)
      s.wanted = new Set(s.ranked.slice(0, POOL))
    }

    // A light whose spot is gone (deleted, or its decoration unmounted) is free at once
    for (const slot of s.slots) {
      if (slot.spot && !live(slot.spot)) {
        slot.spot = null
        slot.level = 0
      }
    }

    // Wanted spots without a light take any free one, and start dark
    const served = new Set(s.slots.map((slot) => slot.spot))
    for (const spot of s.wanted) {
      if (served.has(spot) || !live(spot)) continue
      const free = s.slots.find((slot) => !slot.spot)
      if (!free) break
      free.spot = spot
      free.level = 0
    }

    const step = Math.min(delta, 0.1) * FADE
    s.slots.forEach((slot, i) => {
      const light = lights.current[i]
      if (!light) return
      const { spot } = slot
      if (!spot) {
        light.intensity = 0
        return
      }

      // Fade toward lit while wanted, toward dark once not; a dark unwanted light is free again
      const target = s.wanted.has(spot) ? 1 : 0
      slot.level = target > slot.level ? Math.min(1, slot.level + step) : Math.max(0, slot.level - step)
      if (slot.level === 0 && target === 0) {
        slot.spot = null
        light.intensity = 0
        return
      }

      // Decorations can move (dragged in the editor), so follow them every frame
      spot.anchor.getWorldPosition(light.position)
      light.color.set(spot.color)
      light.distance = spot.distance
      const base = spot.pulse ? spot.intensity * (0.85 + 0.25 * Math.sin(t * 1.6)) : spot.intensity
      light.intensity = base * slot.level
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
