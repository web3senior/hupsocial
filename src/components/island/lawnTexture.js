/**
 * @file components/island/lawnTexture.js
 * @description The island's lawn: a tile of fine grass blades painted once in the browser, which
 * the land shader (Scenery) lays over the green so the meadow reads as small soft grass rather
 * than flat colour.
 */

import * as THREE from 'three'

const seeded = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const LAWN_SIZE = 512
const LAWN_BLADES = 9000

let lawn = null
/**
 * A tile of fine grass painted once in the browser: blade strokes laid over each other, dark in the
 * gaps and brighter toward each tip, leaning mostly one way like a lawn the wind has combed. Grey,
 * with 0.5 meaning "the ground's own colour" (the land shader doubles it), so it shades whatever
 * green it lies on. Each blade is also drawn a tile over wherever it crosses an edge, so it tiles.
 */
export const lawnTexture = () => {
  if (lawn || typeof document === 'undefined') return lawn
  const canvas = document.createElement('canvas')
  canvas.width = LAWN_SIZE
  canvas.height = LAWN_SIZE
  const context = canvas.getContext('2d')
  context.fillStyle = 'rgb(112, 112, 112)'
  context.fillRect(0, 0, LAWN_SIZE, LAWN_SIZE)
  context.lineCap = 'round'
  const random = seeded(2026)
  for (let i = 0; i < LAWN_BLADES; i++) {
    const x = random() * LAWN_SIZE
    const y = random() * LAWN_SIZE
    const length = 10 + random() * 18
    const lean = -Math.PI / 2 + (random() - 0.5) * 1.3
    const curl = (random() - 0.5) * 0.9
    const tipX = x + Math.cos(lean) * length
    const tipY = y + Math.sin(lean) * length
    const bendX = x + Math.cos(lean + curl) * length * 0.55
    const bendY = y + Math.sin(lean + curl) * length * 0.55
    // Later blades lie on top and catch more light, so the lawn has depth
    const lift = i / LAWN_BLADES
    const root = Math.round(100 + lift * 25)
    const tip = Math.round(150 + lift * 60 + random() * 35)
    context.lineWidth = 1.2 + random() * 1.4
    for (const ox of [-LAWN_SIZE, 0, LAWN_SIZE]) {
      for (const oy of [-LAWN_SIZE, 0, LAWN_SIZE]) {
        if (x + ox < -40 || x + ox > LAWN_SIZE + 40 || y + oy < -40 || y + oy > LAWN_SIZE + 40) continue
        const shade = context.createLinearGradient(x + ox, y + oy, tipX + ox, tipY + oy)
        shade.addColorStop(0, `rgb(${root}, ${root}, ${root})`)
        shade.addColorStop(1, `rgb(${tip}, ${tip}, ${tip})`)
        context.strokeStyle = shade
        context.beginPath()
        context.moveTo(x + ox, y + oy)
        context.quadraticCurveTo(bendX + ox, bendY + oy, tipX + ox, tipY + oy)
        context.stroke()
      }
    }
  }
  lawn = new THREE.CanvasTexture(canvas)
  lawn.wrapS = THREE.RepeatWrapping
  lawn.wrapT = THREE.RepeatWrapping
  lawn.anisotropy = 8
  return lawn
}
