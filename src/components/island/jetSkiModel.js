/** Shared, vertex-painted jet ski. The bow points down +z and y = 0 is the waterline. */
import * as THREE from 'three'
import { model, piece } from './modelPieces'

const keel = '#102339'
const rubber = '#203449'
const saddle = '#344b60'
const white = '#f1faff'
const mint = '#5bf3e0'
const teal = '#00b9be'
const ocean = '#00718f'
const orange = '#ff642d'
const glass = '#174363'
const steel = '#9db9ca'
const across = [0, 0, Math.PI / 2]
const along = [Math.PI / 2, 0, 0]

// Each section gives z, half-width, bottom and top. Run a strip between each
// pair of creases on the profile, mirrored about the keel. Separate strips
// keep hard edges across the hull and smooth shading along its length.
function shell(sections, profile) {
  const positions = []
  const indices = []
  const colors = []
  const paint = new THREE.Color()
  for (const side of [-1, 1]) {
    for (let i = 0; i < profile.length - 1; i++) {
      paint.set(profile[i][2])
      for (let j = 0; j < sections.length; j++) {
        const [z, width, base, top] = sections[j]
        const n = positions.length / 3
        for (const [x, y] of [profile[i], profile[i + 1]]) {
          positions.push(side * x * width, base + (top - base) * y, z)
          colors.push(paint.r, paint.g, paint.b)
        }
        if (j === 0) continue
        if (side > 0) indices.push(n - 2, n - 1, n, n, n - 1, n + 1)
        else indices.push(n - 2, n, n - 1, n, n + 1, n - 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
  geometry.computeVertexNormals()
  return geometry
}

function buildJetSki() {
  const hull = shell([
    [-1.32, 0, 0.045, 0.045], [-1.29, 0.38, -0.13, 0.18],
    [-1.18, 0.49, -0.2, 0.2], [-0.88, 0.53, -0.24, 0.21],
    [-0.35, 0.54, -0.25, 0.2], [0.2, 0.54, -0.24, 0.2],
    [0.54, 0.56, -0.2, 0.25], [0.85, 0.52, -0.1, 0.32],
    [1.12, 0.41, 0.052, 0.385], [1.32, 0.235, 0.21, 0.44],
    [1.43, 0.085, 0.331, 0.44], [1.46, 0, 0.39, 0.39],
  ], [
    [0, 0, keel], [0.74, 0.26, ocean], [0.94, 0.57, white],
    [0.98, 0.71, keel], [1, 0.78, keel], [1, 0.86, teal],
    [0.965, 0.94, mint], [0.91, 1, teal], [0, 1],
  ])
  const deck = shell([
    [-1.12, 0, 0.2, 0.2], [-1.04, 0.22, 0.18, 0.39],
    [-0.84, 0.29, 0.17, 0.52], [-0.56, 0.28, 0.17, 0.56],
    [-0.22, 0.21, 0.17, 0.55], [0.08, 0.195, 0.17, 0.57],
    [0.33, 0.21, 0.17, 0.66], [0.51, 0.38, 0.19, 0.785],
    [0.68, 0.495, 0.23, 0.84], [0.87, 0.45, 0.27, 0.756],
    [1.06, 0.385, 0.32, 0.61], [1.3, 0.205, 0.37, 0.475],
    [1.42, 0, 0.4, 0.4],
  ], [
    [0, 0, ocean], [0.92, 0, ocean], [1, 0.31, teal],
    [0.992, 0.378, orange], [0.985, 0.433, teal],
    [0.975, 0.52, white], [0.91, 0.68, white], [0.62, 0.94, teal],
    [0.4, 0.985, teal], [0, 1],
  ])
  const seat = shell([
    [-0.99, 0, 0.44, 0.44], [-0.94, 0.19, 0.418, 0.63],
    [-0.8, 0.24, 0.43, 0.7], [-0.59, 0.236, 0.48, 0.73],
    [-0.47, 0.22, 0.485, 0.686], [-0.38, 0.185, 0.5, 0.62],
    [-0.18, 0.156, 0.52, 0.614], [0.06, 0.145, 0.515, 0.65],
    [0.25, 0.139, 0.56, 0.7], [0.36, 0, 0.63, 0.63],
  ], [
    [0, 0, keel], [0.93, 0, rubber], [1, 0.52, orange],
    [0.985, 0.64, rubber], [0.91, 0.85, saddle], [0.69, 0.97, saddle], [0, 1],
  ])
  const windshield = shell([
    [0.59, 0, 0.76, 0.76], [0.63, 0.22, 0.753, 1.024],
    [0.708, 0.246, 0.77, 1.018], [0.87, 0.194, 0.738, 0.844],
    [0.985, 0, 0.66, 0.66],
  ], [
    [0, 0, rubber], [1, 0, glass], [0.85, 0.71, '#257695'],
    [0.72, 0.92, '#75d9e8'], [0.66, 0.96, glass], [0, 1],
  ])
  const inked = [
    hull, deck, seat, windshield,
    piece('rod', rubber, [0, 0.804, 0.563], [0.097, 0.62, 0.097], [-0.26, 0, 0]),
    piece('rod', steel, [0, 1.1, 0.49], [0.026, 0.77, 0.026], across),
    piece('box', rubber, [0, 1.097, 0.485], [0.28, 0.103, 0.152], [-0.56, 0, 0]),
    piece('rod', rubber, [0, 0.07, -1.289], [0.119, 0.15, 0.119], along),
    piece('rod', orange, [0, 0.422, -1.061], [0.028, 0.39, 0.028], across),
  ]
  const detail = [
    piece('box', glass, [0, 1.111, 0.415], [0.194, 0.079, 0.025], [-0.56, 0, 0]),
    piece('box', mint, [0, 1.109, 0.395], [0.143, 0.018, 0.009], [-0.56, 0, 0]),
    piece('rod', steel, [0, 0.07, -1.36], [0.097, 0.02, 0.097], along),
    piece('rod', '#081420', [0, 0.07, -1.373], [0.076, 0.01, 0.076], along),
    piece('box', rubber, [0, 0.199, -1.145], [0.85, 0.035, 0.19]),
    piece('box', orange, [0, 0.598, 1.078], [0.098, 0.021, 0.19], [0.575, 0, 0]),
  ]
  for (const side of [-1, 1]) {
    detail.push(
      // Recessed traction mats, stern grab rail and twin tail lamps.
      piece('box', rubber, [side * 0.352, 0.2, -0.176], [0.227, 0.018, 1.07]),
      piece('box', rubber, [side * 0.392, 0.21, -0.923], [0.148, 0.023, 0.442]),
      piece('rod', orange, [side * 0.18, 0.459, -0.994], [0.027, 0.174, 0.027], [1.04, 0, 0]),
      piece('box', '#ff4838', [side * 0.264, 0.137, -1.29], [0.179, 0.046, 0.032], [0, 0, side * 0.1]),
      // Grips and throttle collars.
      piece('rod', keel, [side * 0.312, 1.1, 0.49], [0.036, 0.196, 0.036], across),
      piece('rod', orange, [side * 0.22, 1.1, 0.49], [0.046, 0.028, 0.046], across),
      piece('rod', teal, [side * 0.406, 1.1, 0.49], [0.039, 0.022, 0.039], across),
      // Swept headlights and air intakes.
      piece('bead', keel, [side * 0.304, 0.489, 1.113], [0.066, 0.048, 0.213], [0.14, -side * 0.54, 0]),
      piece('bead', '#cdffff', [side * 0.328, 0.497, 1.14], [0.044, 0.029, 0.161], [0.14, -side * 0.54, 0]),
      piece('bead', keel, [side * 0.461, 0.565, 0.77], [0.031, 0.046, 0.129], [0.16, -side * 0.22, side * 0.18]),
    )
    for (let i = 0; i < 7; i++) {
      detail.push(piece('box', saddle, [side * 0.356, 0.211, -0.63 + i * 0.143], [0.175, 0.009, 0.023], [0, side * 0.25, 0]))
    }
  }
  return model(inked, detail)
}

export const jetSkiModel = buildJetSki()
