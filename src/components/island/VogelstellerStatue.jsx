'use client'

/**
 * @file components/island/VogelstellerStatue.jsx
 * @description Fabian Vogelsteller's statue (terrain STATUE), made with his permission: a painted
 * figure of him half again life size (vogelstellerFigure), waving at whoever arrives, on a low round
 * stone base with his name in bronze letters round its rim. Built in the statue's own frame: +z is
 * the way he faces (toward where visitors arrive).
 */

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { STATUE, heightAt } from './terrain'
import { SIGN_DEPTH, gradientMap, outline, toon } from './toon'
import { buildVogelsteller, disposeVogelsteller } from './vogelstellerFigure'

/** Half again life size: he stands a head and a half over the islanders. */
const FIGURE_SCALE = 1.5
const BASE = { radius: 0.95, rise: 0.36, lip: 0.06 }
/** The name band round the base: its height in metres, and its canvas width (the canvas keeps the band's proportions, so letters aren't stretched). */
const BAND = { height: 0.22, width: 4096 }
const STONE = '#cbbda9'
const STONE_LIGHT = '#ddd1bf'

/** His name round the front of the base, in raised bronze letters on a clear band. */
function nameBand() {
  const canvas = document.createElement('canvas')
  canvas.width = BAND.width
  canvas.height = Math.round((BAND.width * BAND.height) / (Math.PI * 2 * (BASE.radius + 0.012)))
  const g = canvas.getContext('2d')
  const { height } = canvas
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const write = (text, y, weight, size) => {
    g.font = `${weight} ${size}px Georgia, "Times New Roman", serif`
    g.fillStyle = '#4a2e12'
    g.fillText(text, canvas.width / 2, y + size * 0.06)
    g.fillStyle = '#e2b26a'
    g.fillText(text, canvas.width / 2, y)
  }
  write('FABIAN VOGELSTELLER', height * 0.4, 700, Math.round(height * 0.5))
  write('ERC-20 · ERC-725 · LUKSO', height * 0.82, 400, Math.round(height * 0.24))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

export default function VogelstellerStatue() {
  // The base reaches down to the lowest ground under it and stands clear of the highest
  const ground = useMemo(() => {
    const reach = BASE.radius
    const heights = [[0, 0], [-reach, 0], [reach, 0], [0, -reach], [0, reach]].map(([dx, dz]) => heightAt(STATUE.x + dx, STATUE.z + dz))
    return { low: Math.min(...heights), high: Math.max(...heights) }
  }, [])
  const sink = ground.high - ground.low + 0.1
  const built = useMemo(
    () => ({
      figure: buildVogelsteller(),
      // Straight-sided, so the name band stands clear of it all the way down
      base: new THREE.CylinderGeometry(BASE.radius, BASE.radius, BASE.rise + sink, 56),
      lip: new THREE.CylinderGeometry(BASE.radius + 0.04, BASE.radius + 0.04, BASE.lip, 56),
      // Open, its seam behind him so the name sits centred on the front
      band: new THREE.CylinderGeometry(BASE.radius + 0.012, BASE.radius + 0.012, BAND.height, 96, 1, true, Math.PI),
      name: nameBand(),
    }),
    [sink],
  )
  useEffect(
    () => () => {
      disposeVogelsteller(built.figure)
      for (const part of [built.base, built.lip, built.band, built.name]) part.dispose()
    },
    [built],
  )

  const top = BASE.rise + BASE.lip
  return (
    <group position={[STATUE.x, ground.high, STATUE.z]} rotation-y={STATUE.facing}>
      <group position-y={BASE.rise - (BASE.rise + sink) / 2}>
        <mesh geometry={built.base} material={toon(STONE)} castShadow receiveShadow />
        <mesh geometry={built.base} material={outline(STONE)} />
      </group>
      <group position-y={BASE.rise + BASE.lip / 2}>
        <mesh geometry={built.lip} material={toon(STONE_LIGHT)} castShadow receiveShadow />
        <mesh geometry={built.lip} material={outline(STONE_LIGHT)} />
      </group>
      <mesh geometry={built.band} position-y={BASE.rise * 0.52}>
        <meshToonMaterial {...SIGN_DEPTH} map={built.name} gradientMap={gradientMap()} transparent depthWrite={false} />
      </mesh>
      <group position-y={top} scale={FIGURE_SCALE}>
        {built.figure.parts.map((part, i) => (
          <group key={i}>
            <mesh geometry={part.geometry} material={part.material} castShadow receiveShadow />
            {part.line && <mesh geometry={part.geometry} material={outline(part.line)} />}
          </group>
        ))}
      </group>
    </group>
  )
}
