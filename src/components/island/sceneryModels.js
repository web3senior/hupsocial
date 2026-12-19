import * as THREE from 'three'
import { model, piece } from './modelPieces'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** A different colour per part, without extra materials on the merged mesh. */
export function tint(geometry, color) {
  const paint = new THREE.Color(color)
  const data = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < data.length; i += 3) paint.toArray(data, i)
  return geometry.setAttribute('color', new THREE.BufferAttribute(data, 3))
}

/** A small five-petalled bloom. A single copy is shared across the meadows. */
export function daisy() {
  const parts = [
    tint(new THREE.CylinderGeometry(0.018, 0.024, 0.52, 4).translate(0, 0.15, 0), '#488329'),
    tint(new THREE.SphereGeometry(0.072, 5, 3).translate(0, 0.43, 0), '#ffad18'),
  ]
  for (let i = 0; i < 5; i++) {
    const petal = new THREE.SphereGeometry(1, 4, 3).scale(0.064, 0.034, 0.11)
    parts.push(tint(petal.translate(0, 0.41, 0.11).rotateY(i * Math.PI * 0.4), '#fff3b3'))
  }
  return mergeGeometries(parts)
}

/** Broken facets and a gradient from deep shade to sunlit tips, shared by each instance. */
export function outcrop(bottom, top, detail = 1, roughness = 0.13) {
  const shape = new THREE.IcosahedronGeometry(1, detail)
  const { position, normal } = shape.attributes
  const colors = new Float32Array(position.count * 3)
  const low = new THREE.Color(bottom)
  const high = new THREE.Color(top)
  const paint = new THREE.Color()
  const radial = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    radial.fromBufferAttribute(position, i)
    const { x, y, z } = radial
    const lobe = Math.cos(5 * x + 2 * z) * Math.sin(4 * z - 3 * y)
    const r = 1 + lobe * roughness
    position.setXYZ(i, x * r, y * r, z * r)
    paint.copy(low).lerp(high, Math.pow(0.5 + 0.5 * y, 1.65)).multiplyScalar(1 + 0.14 * lobe).toArray(colors, i * 3)
  }
  shape.computeVertexNormals()
  // Keep the angular faces on rocks but roll light gently across a tree crown.
  if (detail > 1) {
    const face = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
      radial.fromBufferAttribute(position, i).normalize()
      face.fromBufferAttribute(normal, i).lerp(radial, 0.68).normalize()
      normal.setXYZ(i, face.x, face.y, face.z)
    }
  }
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return shape
}

const timber = '#86452c'
const trim = '#542f26'
const glass = '#41616c'

/** A timber-framed beach cottage with lapped roof courses and flower boxes. */
export function cottage(red) {
  const windows = []
  const tiles = red ? ['#a33527', '#d84f2d', '#ed6938'] : ['#a35c2a', '#d98933', '#ffbc50']
  const walls = [
    piece('box', trim, [0, 0, 0], [4.35, 0.55, 3.8]),
    piece('box', '#ffe1a3', [0, 1.56, 0], [4, 2.6, 3.4]),
  ]
  const detail = [
    piece('box', timber, [0, 0.15, 2.02], [1.65, 0.25, 0.56]),
    piece('box', trim, [0, 1.28, 1.74], [1.16, 2.1, 0.15]),
    piece('box', '#bf7041', [0, 1.24, 1.84], [0.92, 1.9, 0.09]),
    piece('ball', '#ffcc59', [0.32, 1.15, 1.93], 0.075),
    piece('box', trim, [0, 2.76, 0], [4.65, 0.2, 4]),
    piece('box', '#9c5441', [1.23, 4.17, -0.5], [0.52, 1.55, 0.52]),
    piece('box', trim, [1.23, 4.96, -0.5], [0.68, 0.17, 0.68]),
  ]
  for (let i = 0; i < 3; i++) {
    const height = 2.32 - i * 0.7
    walls.push(piece('pyramid', tiles[i], [0, 2.8 + i * 0.7 + height / 2, 0], [3.65 - i * 1.03, height, 3.65 - i * 1.03], [0, Math.PI / 4, 0]))
  }
  for (const side of [-1, 1]) {
    const x = side * 1.25
    windows.push(
      new THREE.BoxGeometry(0.8, 0.93, 0.05).translate(x, 1.66, 1.82),
      new THREE.BoxGeometry(0.05, 0.98, 1.1).translate(side * 2.06, 1.74, 0),
    )
    for (const z of [-1.7, 1.7]) detail.push(piece('box', timber, [side * 1.94, 1.5, z], [0.2, 2.6, 0.2]))
    detail.push(
      piece('box', trim, [x, 1.66, 1.74], [0.95, 1.1, 0.11]),
      piece('box', '#ffda94', [x, 1.66, 1.85], [0.07, 0.95, 0.05]),
      piece('box', '#ffda94', [x, 1.66, 1.85], [0.82, 0.07, 0.05]),
      piece('box', timber, [x, 1.04, 1.92], [1.03, 0.25, 0.42]),
      piece('ball', '#539d3c', [x, 1.18, 1.94], [0.49, 0.12, 0.16]),
      piece('box', trim, [side * 2, 1.74, 0], [0.1, 1.16, 1.29]),
      piece('box', timber, [side * 2.1, 1.74, 0], [0.05, 1, 0.1]),
    )
    for (const k of [-1, 0, 1]) detail.push(piece('ball', k ? '#ff8164' : '#fff1aa', [x + k * 0.3, 1.26, 2.03], 0.1))
  }
  return { ...model(walls, detail), windows: mergeGeometries(windows) }
}

/** The gallery around the lamp, its glazing bars, the front door and the tower windows. */
export function lighthouseTrim() {
  const iron = '#39404e'
  const detail = [
    piece('rod', iron, [0, 11.04, 0], [1.57, 0.24, 1.57]),
    piece('rod', iron, [0, 12.59, 0], [1.07, 0.14, 1.07]),
    piece('rod', iron, [0, 13.95, 0], [0.048, 0.95, 0.048]),
    piece('ball', '#ffc854', [0, 14.43, 0], 0.13),
    piece('box', trim, [0, 1.42, 1.34], [0.97, 1.93, 0.2]),
    piece('box', '#b74936', [0, 1.37, 1.47], [0.73, 1.8, 0.12]),
  ]
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6
    const x = Math.cos(angle)
    const z = Math.sin(angle)
    detail.push(
      piece('rod', iron, [x * 1.46, 11.49, z * 1.46], [0.04, 0.72, 0.04]),
      piece('box', iron, [x * 1.41, 11.85, z * 1.41], [0.075, 0.09, 0.78], [0, -angle, 0]),
    )
    if (i % 2 === 0) detail.push(piece('rod', iron, [x * 0.85, 11.85, z * 0.85], [0.055, 1.47, 0.055]))
  }
  for (let i = 0; i < 3; i++) {
    const y = 4.1 + i * 2.6
    const z = 1.18 - i * 0.16
    detail.push(piece('ring', iron, [0, y, z], 0.31, [Math.PI / 2, 0, 0]), piece('ball', glass, [0, y, z], [0.3, 0.3, 0.07]))
  }
  return model([], detail)
}
