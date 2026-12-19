'use client'

/**
 * @file components/island/DayNight.jsx
 * @description Island time, inside the 3D scene: the fog, the sky light and the sun (or moon) move
 * with the hour each frame, and so do the sky and sea through their shared uniforms. Changing the
 * setting glides the island to the new look over a second or two instead of snapping. A season or
 * holiday's tint and snow (season.js) are laid over the hour's look the same way. The light's
 * shadow box follows the walker, snapped to whole texels so shadows don't swim.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SEA_UNIFORMS, SKY_UNIFORMS, SUN_DIRECTION, blendLook, islandHour, lightDirection, lookAt, newLook, tickClock } from './daylight'
import { stepSeason, tintLook } from './season'

const SHADOW_REACH = 36
const SHADOW_MAP = 2048

/** @param {{ mode: string, setting: 'auto'|'day'|'night' }} props */
export default function DayNight({ mode, setting }) {
  const light = useRef(null)
  const fog = useRef(null)
  const hemi = useRef(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  // Scratch state the frame loop rewrites in place: the look on screen, the one it's heading for
  const frame = useRef(null)
  if (frame.current == null) {
    const hour = islandHour(setting)
    frame.current = { hour, look: lookAt(hour, newLook()), goal: newLook(), direction: new THREE.Vector3() }
  }

  useEffect(() => {
    const sun = light.current
    sun.target = target
    const extent = mode === 'walk' ? SHADOW_REACH : 190
    Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 600 })
    sun.shadow.camera.updateProjectionMatrix()
  }, [mode, target])

  useFrame(({ scene: world, camera }, delta) => {
    // The hour glides toward the setting's (the short way round the clock), then tracks it
    const wanted = islandHour(setting)
    const state = frame.current
    const { look, goal, direction } = state
    const gap = ((wanted - state.hour + 36) % 24) - 12
    state.hour = Math.abs(gap) < 0.01 ? wanted : (state.hour + gap * Math.min(1, delta * 2.2) + 24) % 24

    // The season or holiday (season.js) eases in, and tints the hour's look before the blend
    stepSeason(delta)
    tintLook(lookAt(state.hour, goal))
    blendLook(look, goal, Math.min(1, delta * 6))
    lightDirection(state.hour, direction)
    SUN_DIRECTION.lerp(direction, Math.min(1, delta * 6)).normalize()

    SKY_UNIFORMS.uTop.value.copy(look.top)
    SKY_UNIFORMS.uHorizon.value.copy(look.horizon)
    SKY_UNIFORMS.uNight.value += (look.night - SKY_UNIFORMS.uNight.value) * Math.min(1, delta * 4)
    SKY_UNIFORMS.uStars.value = look.stars
    tickClock(SKY_UNIFORMS.uTime, delta)
    SEA_UNIFORMS.uShallow.value.copy(look.water)
    SEA_UNIFORMS.uDeep.value.copy(look.deep)
    SEA_UNIFORMS.uFoam.value.copy(look.foam)
    fog.current.color.copy(look.fog)
    // At map height the camera itself can be hundreds of metres off the ground.
    // Keep that air clear so the outer islands don't disappear on portrait screens.
    const altitude = mode === 'map' ? camera.position.y : 0
    fog.current.near = Math.max(160, altitude)
    fog.current.far = fog.current.near + 790
    hemi.current.color.copy(look.hemiSky)
    hemi.current.groundColor.copy(look.hemiGround)
    hemi.current.intensity = look.hemi

    const sun = light.current
    sun.color.copy(look.light)
    sun.intensity = look.lightPower
    const visitor = mode === 'walk' ? world.getObjectByName('visitor') : null
    const texel = (SHADOW_REACH * 2) / SHADOW_MAP
    const x = visitor ? Math.round(visitor.position.x / texel) * texel : 0
    const z = visitor ? Math.round(visitor.position.z / texel) * texel : 0
    target.position.set(x, 0, z)
    target.updateMatrixWorld()
    sun.position.set(x + SUN_DIRECTION.x * 200, SUN_DIRECTION.y * 200, z + SUN_DIRECTION.z * 200)
  })

  return (
    <>
      <fog ref={fog} attach="fog" args={['#ffe8ee', 160, 950]} />
      <hemisphereLight ref={hemi} args={['#ffffff', '#f6dfa8', 1.05]} />
      <primitive object={target} />
      <directionalLight ref={light} color="#fff6e6" intensity={1.55} castShadow shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]} shadow-normalBias={0.03} />
    </>
  )
}
