/**
 * Hands and open footwear for the islander rig. Work in millimetres, in a
 * right foot's frame (forward along Z) or along a hanging hand (wrist to
 * fingertips along Z). Mirror the vertices and winding together.
 */
import * as THREE from 'three'
import { skinMaterial } from './islanderBody'
import { toon } from './toon'

const { lerp } = THREE.MathUtils
const TAU = Math.PI * 2
const quiet = { line: false, cast: false }
const polish = ['#52ddec', '#ffcc41', '#9ddd68', '#ff7186', '#d975cc'].map(hex => new THREE.Color(hex))

// Each section is [distance, centre across, half width, underside, top].
// The softer, flatter underside sits against the footbed or palm.
function sculpt(transform, reverse, skin) {
  const positions = []
  const colors = []
  const faces = []
  const vertex = (x, y, z, color, value) => {
    positions.push(...transform(x, y, z))
    colors.push(color.r * value, color.g * value, color.b * value)
  }
  const strip = (columns, rows, sample, wrap) => {
    const start = positions.length / 3
    const width = wrap ? columns : columns + 1
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < width; i++) {
        sample(i / columns, j)
        if (j === rows - 1 || i === columns) continue
        const a = start + j * width + i
        const b = start + j * width + (i + 1) % width
        if (reverse) faces.push(a, a + width, b, b, a + width, b + width)
        else faces.push(a, b, a + width, b, b + width, a + width)
      }
    }
  }
  const loft = (sections, columns = 20) => {
    strip(columns, sections.length, (u, j) => {
      const [z, x, r, bottom, top] = sections[j]
      const c = Math.cos(TAU * u)
      const s = Math.sin(TAU * u)
      const h = s < 0 ? -Math.pow(-s, 0.65) : s
      vertex(x + r * c, lerp(bottom, top, 0.5 + h * 0.5), z, skin, 0.92 + 0.08 * h)
    }, true)
  }

  // Rounded pads, a slight dip between joints, and a nail following the
  // same curvature as the tip. Toes rest flat, fingers curl into the palm.
  const digit = (x, z, radius, length, fan, curl, nail, toe = false) => {
    const point = (t, width, angle, lift, color, shade) => {
      const r = radius * width
      const bend = Math.max(0, t - 0.24)
      const y = toe ? radius * (1.06 - 0.36 * t) : -curl * bend * bend
      const h = Math.sin(angle)
      vertex(x + fan * t + r * Math.cos(angle), y + (r * 0.96 + lift) * h, z + length * t, color, shade)
    }
    const joints = [
      [0, 0.48], [0.14, 1.02], [0.33, 1], [0.47, 0.94], [0.54, 0.98], [0.65, 0.86],
      [0.73, 0.88], [0.82, 0.84], [0.9, 0.76], [0.96, 0.57], [0.99, 0.31], [1, 0],
    ]
    strip(12, joints.length, (u, j) => {
      const [t, width] = joints[j]
      const shade = lerp(0.75, 1, Math.min(1, t * 2.5)) * (0.93 + 0.07 * Math.sin(TAU * u))
      point(t, width, TAU * u, 0, skin, shade)
    }, true)
    if (!nail) return
    const arc = [0.3, 0.69, 0.74, 0.66, 0.34]
    strip(6, arc.length, (u, j) => {
      const [t, width] = joints[j + 5]
      point(t, width, Math.PI / 2 + (u * 2 - 1) * arc[j], 0.55, nail, j === 0 ? 0.85 : 1)
    }, false)
  }
  const geometry = () => {
    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    mesh.setIndex(faces)
    mesh.computeVertexNormals()
    return mesh
  }
  return { loft, digit, geometry }
}

const naturalNail = skin => skin.clone().lerp(new THREE.Color('#ffe3d9'), 0.32)

/** Thumb forward, palm inward. A glove uses the same silhouette without nails. */
export function buildHand(hand, side, look, add, glove) {
  const scale = look.woman ? 0.0009 : 0.001
  const skin = new THREE.Color(glove ? glove.color : look.skin)
  const nail = glove ? null : naturalNail(skin)
  const { loft, digit, geometry } = sculpt((x, y, z) => [side * scale * y, -scale * z, scale * x], side > 0, skin)
  loft([
    [-10, 0, 19, -14, 14], [0, 0, 26, -20, 20], [15, 1, 29, -21, 20],
    [35, 3, 37, -22, 18], [56, 1, 41, -21, 16], [72, 0, 42, -17, 15],
    [83, 1, 40, -14, 13], [90, 4, 36, -11, 10], [96, 6, 25, -7, 7], [99, 7, 0, 0, 0],
  ])
  const nails = look.woman && look.top === 'nude' ? polish : null
  digit(30, 78, 10.4, 91, 4, 29, nails?.[0] ?? nail)
  digit(10, 83, 10.5, 95, 1, 38, nails?.[1] ?? nail)
  digit(-10, 81, 9.9, 86, -2, 46, nails?.[2] ?? nail)
  digit(-29, 72, 8.8, 72, -4, 49, nails?.[3] ?? nail)
  digit(19, 26, 13, 77, 38, 39, nails?.[4] ?? nail)
  add(hand, geometry(), skinMaterial(look, '#ffffff'), { line: false })
}

// A cupped heel, arched midfoot and broad ball tapering off toward the
// little toe. The centre of the ankle is at x = z = 0.
const footProfile = [
  [-60, 0, 0, 27, 27], [-58, 0, 14, 14, 42], [-51, 0, 25, 4, 54],
  [-40, 0, 32, 0, 65], [-24, 0, 35, -1, 74], [-5, 0, 36, -1, 79],
  [15, 1, 36, 1, 73], [32, 3, 36, 5, 62], [52, 5, 37, 8, 52],
  [72, 5, 41, 5, 43], [94, 3, 48, 0, 37], [112, 1, 52, -1, 34],
  [126, 0, 52, -1, 32], [136, -4, 47, 0, 30], [145, -13, 36, 1, 26],
  [152, -22, 25, 3, 22], [156, -28, 16, 5, 19], [158, -30, 0, 11, 11],
]

// A little room beyond the heel and toe pads, with a straighter outer edge.
function sandalOutline(side, scale) {
  const shape = new THREE.Shape()
  shape.moveTo(0, -68)
  shape.bezierCurveTo(47, -68, 42, -28, 45, 28)
  shape.bezierCurveTo(49, 79, 63, 117, 57, 150)
  shape.bezierCurveTo(52, 184, 2, 205, -32, 205)
  shape.bezierCurveTo(-59, 205, -61, 175, -58, 123)
  shape.bezierCurveTo(-55, 74, -35, 60, -39, 17)
  shape.bezierCurveTo(-44, -30, -44, -68, 0, -68)
  return new THREE.Shape(shape.getPoints(7).map(p => p.set(side * scale * p.x, scale * p.y)))
}

/** Fit both open shoe styles to the same foot and ankle pivot. */
export function buildFoot(ankle, side, height, look, add) {
  const scale = look.woman ? 0.00091 : 0.001
  const bare = look.shoes === 'bare'
  const bed = (bare ? 0 : 0.018) - height
  const local = (x, y, z) => [side * scale * x, bed + y * 0.001, scale * z]
  const skin = new THREE.Color(look.skin)
  const nail = look.woman ? new THREE.Color(look.print?.[1] ?? look.swim) : naturalNail(skin)
  const { loft, digit, geometry } = sculpt(local, side < 0, skin)
  // Without a sole the heel sits lower. Carry the instep up to the same
  // moving ankle, leaving the arch and the ball at their original heights.
  const profile = bare ? footProfile.map(([z, x, r, bottom, top]) => (
    [z, x, r, bottom, top + 18 * (1 - THREE.MathUtils.smoothstep(Math.abs(z), 12, 59))]
  )) : footProfile
  loft(profile, 24)
  digit(-34, 130, 14.5, 64, -3, 0, nail, true)
  digit(-9, 130, 10.4, 60, 1, 0, nail, true)
  digit(11, 126, 9.7, 55, 1, 0, nail, true)
  digit(29, 119, 8.9, 50, 1, 0, nail, true)
  digit(41, 110, 8.1, 44, 5, 0, nail, true)
  add(ankle, geometry(), skinMaterial(look, '#ffffff'), { line: false })
  if (bare) return

  const outline = sandalOutline(side, scale)
  const tint = amount => toon(`#${new THREE.Color(look.shoeColor).multiplyScalar(amount).getHexString()}`)
  const layer = (offset, depth, material) => {
    const geo = new THREE.ExtrudeGeometry(outline, { depth, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 })
    const sole = add(ankle, geo, material, quiet)
    sole.rotation.x = Math.PI / 2
    sole.position.y = bed - offset
  }
  layer(0.002, 0.004, tint(1.2))
  layer(0.008, 0.008, toon(look.shoeColor))

  const strap = tint(0.8)
  if (look.shoes === 'slides') {
    const band = add(ankle, new THREE.TorusGeometry(0.051, 0.006, 8, 24, Math.PI), strap, quiet)
    band.scale.set(scale * 1000, 0.92, 4.5)
    band.position.set(...local(2, 0, 97))
    band.rotation.x = 0.27
    return
  }
  // Between the first two toes, then up and back over the instep.
  const post = add(ankle, new THREE.CylinderGeometry(0.004, 0.003, 0.03, 10), strap, quiet)
  post.position.set(...local(-22, 15, 151))
  for (const way of [-1, 1]) {
    const path = [
      [-22, 27, 151], [-18 + way * 13, 34, 132], [-8 + way * 29, 39, 106],
      [2 + way * 39, 34, 81], [4 + way * 44, 20, 61], [4 + way * 41, -1, 49],
    ]
    const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...local(...p))))
    add(ankle, new THREE.TubeGeometry(curve, 20, 0.0058, 8, false), strap, quiet)
  }
  const button = add(ankle, new THREE.SphereGeometry(0.008, 12, 8), toon(look.shoeColor), quiet)
  button.position.set(...local(-22, 28, 151))
  button.scale.y = 0.74
}
