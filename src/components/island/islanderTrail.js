/**
 * Western accessories in millimetres. Each row describes an oval by its
 * height, half width, half depth and optional forward offset. The brim,
 * crown and boot cuffs bend the rows around their own centre lines.
 */
import * as THREE from 'three'
import { toon } from './toon'

const quiet = { line: false }
const brass = '#efbc67'
const edge = '#2c1f24'

function leather(parent, add, scale = 1, base = 0, offset = 0) {
  const finish = toon('#ffffff', { vertexColors: true })
  const part = (geometry, color) => {
    const tint = new THREE.Color(color)
    const colors = new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b)
    geometry.setAttribute('color', colors)
    geometry.scale(scale / 1000, 0.001, scale / 1000)
    geometry.translate(0, base, offset)
    add(parent, geometry, finish, quiet)
  }
  const panel = (color, rows, bend, count = 32) => {
    const positions = []
    const faces = []
    for (const [j, [height, width, depth, z = 0]] of rows.entries()) {
      for (let i = 0; i < count; i++) {
        const a = i * 2 * Math.PI / count
        const x = width * Math.sin(a)
        const front = Math.cos(a)
        const y = height + (bend ? bend(x, front, height) : 0)
        positions.push(x, y, z + depth * front)
        if (j === 0) continue
        const p = j * count + i
        const q = j * count + (i + 1) % count
        faces.push(p - count, q - count, p, q - count, q, p)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setIndex(faces)
    geo.computeVertexNormals()
    part(geo, color)
  }
  const stud = (x, y, z, radius, color) => {
    const gem = new THREE.OctahedronGeometry(radius)
    gem.translate(x, y, z)
    part(gem, color)
  }
  return { panel, stud }
}

export function trailHat(head, colors, add) {
  const { panel, stud } = leather(head, add)
  const { felt, band, piping } = colors
  const curl = (x, front) => 57 * (x / 194) ** 4 - 9 * front
  panel(felt, [
    [61, 82, 88], [60, 120, 122], [59, 152, 144], [60, 178, 160],
    [62, 194, 169], [68, 194, 169], [68, 178, 160], [67, 152, 144],
    [68, 120, 122], [69, 82, 88],
  ], curl, 56)
  panel(piping, [[61, 193, 169], [63, 196, 171], [67, 196, 171], [69, 193, 169]], curl, 56)
  // Two raised ridges fold down into the crease along the crown.
  panel(felt, [
    [56, 103, 105], [89, 98, 102], [127, 89, 88], [145, 82, 81],
    [153, 71, 72], [155, 57, 57], [154, 36, 44], [152, 0, 0],
  ], (x, front, y) => -20 * Math.exp(-((x / 29) ** 2)) * THREE.MathUtils.smoothstep(y, 110, 150) - 5 * front)
  panel(band, [[64, 105, 107], [67, 106, 108], [88, 102, 105], [91, 98, 101]], (_, front) => -6 * front)
  for (const s of [-1, 1]) {
    stud(s * 37, 71, 100, 4, brass)
    stud(s * 64, 72, 83, 4, brass)
  }
  stud(0, 72, 108, 16, brass)
  stud(0, 72, 115, 10, '#388d88')
}

/** The shaft stays on the shin while the toe, welt and heel roll on the foot. */
export function trailBoot(knee, foot, side, shinLength, height, look, add) {
  const { hide, trim, strap } = look.wear.shoes.colors
  const scale = look.woman ? 0.95 : 1.04
  const shaft = leather(knee, add, scale, -shinLength, -0.008)
  const scallop = (_, front, y) => -(front > 0 ? 53 : 30) * front ** 6 * THREE.MathUtils.smoothstep(y, 172, 261)
  shaft.panel(hide, [
    [-19, 40, 45], [12, 49, 52], [38, 48, 51], [68, 45, 50],
    [124, 51, 57, -3], [181, 57, 68, -6], [224, 61, 72, -7],
    [266, 62, 75, -7], [316, 65, 77, -6], [316, 47, 53, -6],
  ], scallop)
  shaft.panel(trim, [[252, 63, 76, -7], [262, 65, 77, -7], [318, 67, 79, -6], [318, 63, 75, -6]], scallop)
  shaft.panel(strap, [[302, 67, 79, -6], [310, 69, 81, -6], [319, 68, 80, -6], [320, 53, 65, -6]], scallop)
  shaft.panel(brass, [[299, 68, 80, -6], [303, 68, 80, -6]], scallop)
  for (const [y, w, d, z] of [[37, 52, 56, 0], [115, 55, 62, -3], [188, 62, 74, -6]]) {
    shaft.panel(strap, [[y - 10, w - 3, d - 3, z], [y - 8, w, d, z], [y + 8, w, d, z], [y + 10, w - 3, d - 3, z]],
      (_, front) => -front * 10)
    shaft.stud(side * w, y, z, 9, brass)
  }
  const shoe = leather(foot, add, scale, -height)
  shoe.panel(edge, [[0, 0, 0, -27], [0, 44, 44, -27], [26, 48, 47, -24], [30, 0, 0, -24]])
  const arch = (_, front) => 17 * (1 - THREE.MathUtils.smoothstep(front, -0.58, 0.34)) + 7 * Math.max(0, front) ** 8
  shoe.panel(edge, [[0, 0, 0, 68], [0, 58, 140, 68], [10, 59, 141, 68], [15, 57, 139, 68]], arch)
  shoe.panel(trim, [[11, 59, 141, 68], [16, 59, 141, 68]], arch)
  shoe.panel(hide, [
    [13, 57, 138, 68], [29, 57, 137, 68], [43, 55, 132, 66],
    [58, 52, 111, 49], [77, 50, 79, 16], [100, 48, 58, -2],
    [119, 43, 45, -2], [125, 0, 0],
  ], (x, front, y) => arch(x, front) * (1 - THREE.MathUtils.smoothstep(y, 16, 85)))
}
