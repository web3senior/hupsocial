'use client'

/**
 * @file components/island/ChristmasTree.jsx
 * @description A season set piece (config/islandThemes.js's `christmasTree`): a tall decorated tree
 * on the grass straight ahead of arriving visitors, past "hup.social" in the sand. Four tiers of
 * toon branches, baubles, a gold garland winding to the top with
 * lights twinkling along it, a glowing star, wrapped presents (snow settles on their lids) and two snowmen keeping
 * watch. The lights and star are unlit, so they glow after dark. While it stands it is solid
 * (terrain PIECE_SOLIDS), so visitors walk round it, not through it. The spot is clear of every
 * seeded prop by more than a metre, so placing it moved nothing.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GlobeProp } from './DecorObject'
import { model, piece } from './modelPieces'
import { PIECE_SOLIDS, SPAWN, heightAt } from './terrain'
import { outline, toon } from './toon'

const TREE = { x: -15.4, z: 46.3 }
const BASE = heightAt(TREE.x, TREE.z)
// Facing the arrival point, so the presents and snowmen are on the side visitors see first
const FACING = Math.atan2(SPAWN.x - TREE.x, SPAWN.z - TREE.z)
const SOLID = { x: TREE.x, z: TREE.z, r: 3.2 }

// Tiers of branches, bottom up: radius, height and the height of the middle, in metres
const TIERS = [
  { r: 3.0, h: 3.0, y: 2.3 },
  { r: 2.4, h: 2.6, y: 3.9 },
  { r: 1.8, h: 2.2, y: 5.3 },
  { r: 1.15, h: 1.8, y: 6.6 },
]
const TOP = 7.5
const GREENS = ['#2e7d4f', '#3b9a5e']
const BAUBLES = ['#e8344a', '#f4c542', '#3f7fe0', '#e9eef5', '#b84ad8']
const LIGHT_COLORS = ['#fff3b0', '#ff6f6f', '#7fd4ff', '#a6ff9a', '#ffc46b'].map((color) => new THREE.Color(color))
const LIGHTS = 64
const INK = '#1f4a31'

/** The cone's radius at height `y`: the tier whose skirt reaches out furthest there. */
const radiusAt = (y) =>
  TIERS.reduce((widest, tier) => {
    const s = (y - (tier.y - tier.h / 2)) / tier.h
    return s >= 0 && s <= 1 ? Math.max(widest, tier.r * (1 - s)) : widest
  }, 0)

/** A point on the garland, `t` from 0 at the bottom to 1 at the top, hugging the branches. */
const garlandAt = (t, out = new THREE.Vector3()) => {
  const y = 1.0 + t * (TOP - 1.6)
  const angle = t * Math.PI * 2 * 3.5
  const r = radiusAt(y) * 0.92 + 0.12
  return out.set(Math.sin(angle) * r, y, Math.cos(angle) * r)
}

let built = null
/** The tree's geometry, built on first use and kept: branches, trunk, baubles, garland, star. */
function treeParts() {
  if (built) return built
  const tiers = TIERS.map((tier, i) => piece('cone', GREENS[i % 2], [0, tier.y, 0], [tier.r, tier.h, tier.r]))
  const trunk = piece('rod', '#7a4a2a', [0, 0.55, 0], [0.42, 1.1, 0.42])
  // Baubles round each tier's lower half, just proud of the branches
  const baubles = TIERS.flatMap((tier, t) =>
    Array.from({ length: 9 - t }, (_, i) => {
      const s = 0.12 + ((i * 37) % 10) / 22
      const y = tier.y - tier.h / 2 + s * tier.h
      const angle = (i / (9 - t)) * Math.PI * 2 + t * 0.7
      const r = tier.r * (1 - s) + 0.08
      return piece('ball', BAUBLES[(i + t) % BAUBLES.length], [Math.sin(angle) * r, y, Math.cos(angle) * r], 0.16)
    }),
  )
  const branches = model([trunk, ...tiers])
  const decorations = model([], baubles)
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 80 }, (_, i) => garlandAt(i / 79)))
  const garland = new THREE.TubeGeometry(curve, 360, 0.055, 6)
  // A five-pointed star, thick enough to read from the side
  const shape = new THREE.Shape()
  for (let i = 0; i <= 10; i++) {
    const angle = (i / 10) * Math.PI * 2
    const r = i % 2 ? 0.26 : 0.62
    shape[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * r, Math.cos(angle) * r)
  }
  const star = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 })
  star.center()
  const bulb = new THREE.SphereGeometry(0.1, 8, 6)
  built = { branches, decorations, garland, star, bulb }
  return built
}

/** A soft round glow, for the star's halo. */
function haloTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  glow.addColorStop(0, 'rgba(255, 236, 160, 0.9)')
  glow.addColorStop(0.35, 'rgba(255, 214, 110, 0.35)')
  glow.addColorStop(1, 'rgba(255, 200, 80, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 128, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/**
 * Presents round the foot of the tree, on the side facing visitors: angle off the facing, distance,
 * size (metres), turn, and their wrapping and ribbon.
 */
const PRESENTS = [
  [-0.9, 3.35, 0.7, 0.4, '#d6303f', '#f4c542'],
  [-0.45, 3.5, 0.85, 1.1, '#2e8b57', '#f6f1e4'],
  [-0.1, 3.3, 0.6, 2.3, '#3f7fe0', '#ffffff'],
  [0.25, 3.55, 0.8, 0.7, '#f4c542', '#d6303f'],
  [0.6, 3.35, 0.65, 1.9, '#b84ad8', '#f4c542'],
  [1.0, 3.45, 0.8, 2.8, '#f6f1e4', '#2e8b57'],
  [0.05, 3.95, 0.5, 0.2, '#ff8c42', '#3f7fe0'],
]

const presentModels = new Map()
/** One present a metre a side standing on y = 0: a wrapped box, a ribbon both ways and a bow. */
function presentModel(wrap, ribbon) {
  const key = `${wrap}|${ribbon}`
  if (!presentModels.has(key)) {
    presentModels.set(
      key,
      model(
        [piece('box', wrap, [0, 0.5, 0], [1, 1, 1])],
        [
          piece('box', ribbon, [0, 0.5, 0], [1.03, 1.02, 0.16]),
          piece('box', ribbon, [0, 0.5, 0], [0.16, 1.02, 1.03]),
          piece('ball', ribbon, [-0.13, 1.06, 0], [0.15, 0.1, 0.08], [0, 0, 0.4]),
          piece('ball', ribbon, [0.13, 1.06, 0], [0.15, 0.1, 0.08], [0, 0, -0.4]),
        ],
      ),
    )
  }
  return presentModels.get(key)
}
const SNOWMEN = [
  [-0.95, 4.3],
  [0.95, 4.3],
]

const around = (angle, distance) => {
  const x = TREE.x + Math.sin(FACING + angle) * distance
  const z = TREE.z + Math.cos(FACING + angle) * distance
  return [x, heightAt(x, z), z]
}

export default function ChristmasTree() {
  const parts = treeParts()
  const lights = useRef(null)
  const star = useRef(null)
  const halo = useMemo(() => haloTexture(), [])
  const bulbMaterial = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const starMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd54a', toneMapped: false }), [])
  // Where each light hangs on the garland, its colour and its own twinkle
  const bulbs = useMemo(
    () =>
      Array.from({ length: LIGHTS }, (_, i) => ({
        at: garlandAt((i + 0.5) / LIGHTS),
        color: LIGHT_COLORS[i % LIGHT_COLORS.length],
        speed: 1.4 + ((i * 53) % 17) / 8,
        phase: (i * 2.39) % (Math.PI * 2),
      })),
    [],
  )
  const glow = useMemo(() => new THREE.Color(), [])

  // Solid while it stands: visitors walk round it
  useEffect(() => {
    PIECE_SOLIDS.push(SOLID)
    return () => {
      const at = PIECE_SOLIDS.indexOf(SOLID)
      if (at >= 0) PIECE_SOLIDS.splice(at, 1)
    }
  }, [])

  useEffect(() => {
    const mesh = lights.current
    if (!mesh) return
    const matrix = new THREE.Matrix4()
    bulbs.forEach((bulb, i) => {
      mesh.setMatrixAt(i, matrix.makeTranslation(bulb.at.x, bulb.at.y, bulb.at.z))
      mesh.setColorAt(i, bulb.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [bulbs])

  useEffect(
    () => () => {
      halo.dispose()
      bulbMaterial.dispose()
      starMaterial.dispose()
    },
    [halo, bulbMaterial, starMaterial],
  )

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    const mesh = lights.current
    if (mesh?.instanceColor) {
      bulbs.forEach((bulb, i) => {
        const level = 0.45 + 0.55 * Math.max(0, Math.sin(time * bulb.speed + bulb.phase))
        mesh.setColorAt(i, glow.copy(bulb.color).multiplyScalar(level))
      })
      mesh.instanceColor.needsUpdate = true
    }
    if (star.current) star.current.rotation.y = time * 0.6
  })

  return (
    <group>
      <group position={[TREE.x, BASE, TREE.z]} rotation-y={FACING}>
        {/* No snow on the branches: their slopes would catch it all and the tree would go white */}
        <mesh geometry={parts.branches.body} material={toon('#ffffff', { vertexColors: true })} castShadow receiveShadow />
        <mesh geometry={parts.branches.hull} material={outline(INK)} />
        <mesh geometry={parts.decorations.body} material={toon('#ffffff', { vertexColors: true })} />
        <mesh geometry={parts.garland} material={toon('#f2c14e')} />
        <instancedMesh ref={lights} args={[parts.bulb, bulbMaterial, LIGHTS]} frustumCulled={false} />
        <group position-y={TOP + 0.35}>
          <mesh ref={star} geometry={parts.star} material={starMaterial} />
          <sprite scale={2.6}>
            <spriteMaterial map={halo} blending={THREE.AdditiveBlending} depthWrite={false} transparent toneMapped={false} />
          </sprite>
        </group>
      </group>
      {PRESENTS.map(([angle, distance, size, turn, wrap, ribbon], i) => {
        const present = presentModel(wrap, ribbon)
        return (
          <group key={i} position={around(angle, distance)} rotation-y={turn} scale={size}>
            <mesh geometry={present.body} material={toon('#ffffff', { vertexColors: true, snow: true })} castShadow receiveShadow />
            <mesh geometry={present.hull} material={outline('#5a3a3a')} />
          </group>
        )
      })}
      {SNOWMEN.map(([angle, distance], i) => (
        <group key={i} position={around(angle, distance)} rotation-y={FACING + angle * 0.3} scale={1.25}>
          <GlobeProp type="snowman" variant={i} seed={i + 7} />
        </group>
      ))}
    </group>
  )
}
