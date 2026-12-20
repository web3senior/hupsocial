/**
 * Continuous skin for both islander models in every outfit. Each template uses
 * millimetres relative to the hip joint, with +Z toward the viewer. The
 * joints, hands, shoes and accessories remain those of the outfit rig.
 */
import * as THREE from 'three'
import { toon } from './toon'

const TAU = Math.PI * 2
const { smoothstep, lerp } = THREE.MathUtils
const bell = (value, radius) => Math.exp(-((value / radius) ** 2))
const templates = new Map()
const satin = new Map()

// Shade in bind space so the hip folds follow the skin through every pose.
function shadeHips(shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
    #include <color_vertex>
    if (position.z > 0.0 && abs(position.y) < 0.14) {
      vec2 hip = vec2(abs(position.x), position.y) * 1000.0;
      float front = smoothstep(0.025, 0.095, position.z);
      float fold = hip.y + 64.0 - 0.88 * hip.x;
      vec2 crease = vec2((hip.x - 78.0) / 54.0, fold / 14.0);
      vec2 thigh = vec2((hip.x - 92.0) / 55.0, (fold + 31.0) / 32.0);
      float shadow = exp(-dot(crease, crease));
      float light = exp(-dot(thigh, thigh));
      vColor.rgb *= 1.0 + front * (0.055 * light - vec3(0.11, 0.15, 0.16) * shadow);
    }
  `)
}

export function skinMaterial(look, color) {
  const detailed = look.woman && look.top === 'nude' && color === undefined
  color ??= look.skin
  if (!look.woman) return toon(color, { vertexColors: true })
  const key = detailed ? `nude:${color}` : color
  if (!satin.has(key)) {
    const material = new THREE.MeshPhongMaterial({
      color,
      vertexColors: true,
      specular: '#735949',
      shininess: 36,
    })
    if (detailed) material.onBeforeCompile = shadeHips
    satin.set(key, material)
  }
  return satin.get(key)
}

// Height, half width, depth in front, depth behind. The rib cage is
// independent of the shoulder span, with a gentle curve into the neck.
const profiles = {
  man: [
    [-60, 164, 96, 114], [-20, 163, 99, 117], [25, 155, 99, 110],
    [75, 141, 95, 97], [135, 130, 89, 82], [192, 129, 87, 80],
    [247, 139, 90, 92], [310, 158, 97, 108], [375, 181, 108, 121],
    [430, 190, 110, 125], [489, 196, 103, 116], [537, 189, 86, 97],
    [569, 163, 67, 83], [583, 126, 53, 73], [600, 78, 44, 64],
    [617, 55, 43, 58], [650, 51, 45, 50], [704, 53, 48, 47],
  ],
  woman: [
    [-60, 213, 106, 135], [-25, 210, 108, 147], [15, 197, 110, 139],
    [68, 166, 105, 110], [119, 129, 89, 84], [170, 107, 78, 72],
    [203, 104, 78, 70], [253, 113, 83, 79], [304, 135, 90, 98],
    [365, 151, 96, 108], [422, 157, 93, 107], [472, 159, 87, 97],
    [519, 157, 73, 84], [551, 142, 60, 72], [562, 105, 47, 64],
    [579, 66, 38, 53], [603, 43, 37, 46], [642, 39, 39, 41], [692, 41, 39, 40],
  ],
}

// Cubic interpolation with tangents measured in the table's height units.
function sample(rows, y) {
  let i = 0
  while (i < rows.length - 2 && y > rows[i + 1][0]) i++
  const prev = rows[Math.max(0, i - 1)]
  const a = rows[i]
  const b = rows[i + 1]
  const next = rows[Math.min(rows.length - 1, i + 2)]
  const dy = b[0] - a[0]
  const t = THREE.MathUtils.clamp((y - a[0]) / dy, 0, 1)
  return a.slice(1).map((value, k) => {
    const n = k + 1
    const m0 = dy * (b[n] - prev[n]) / (b[0] - prev[0])
    const m1 = dy * (next[n] - a[n]) / (next[0] - a[0])
    return lerp(value, b[n], t * t * (3 - 2 * t)) + t * (1 - t) * (m0 * (1 - t) - m1 * t)
  })
}

// Broad overlapping contours displace the surface itself. Keep small
// changes in value baked into the skin so they also read at dusk.
function trunk(x, y, facing, depth, woman) {
  const u = Math.abs(x)
  const front = facing > 0
  let shade = 1
  let relief = 0
  let warmth = 0
  if (front) {
    const arch = woman ? 510 : 526
    const collar = bell(y - arch - 0.18 * u, 10) * bell(u - 76, 62)
    const navel = bell(x, 8) * bell(y - (woman ? 152 : 149), 9)
    const hollow = bell(x, 12) * bell(y - 270, 103)
    const hip = bell(y - 28 - 0.65 * u, 13) * bell(u - 99, 45)
    relief += 5 * collar - 5 * navel - 2.4 * hollow - 2.5 * hip
    shade -= 0.29 * navel + 0.05 * hollow + 0.06 * hip
    if (woman) {
      // Round the lower chest more tightly than the transition to the
      // collarbone. The tint follows the surface through every pose.
      const centre = 358 - 0.08 * (u - 81)
      const r2 = ((u - 81) / 83) ** 2 + ((y - centre) / (y < centre ? 73 : 108)) ** 2
      const volume = Math.exp(-0.41 * r2 - 0.79 * r2 * r2)
      const lower = bell(y - centre + 69 - 0.005 * (u - 81) ** 2, 13) * bell(u - 81, 63)
      const mark = Math.hypot((u - 84) * 1.08, y - 359)
      const tint = 1 - smoothstep(mark, 8, 21)
      relief += 92 * volume - 5 * lower
      relief += 9 * bell(x, 76) * bell(y - 108, 57) - 2 * navel
      // Bring the front of the hip over the quadriceps before the loop
      // splits so the thighs flow into the pelvis without a horizontal ridge.
      relief += 20 * bell(u - 109, 67) * smoothstep(-y, -57, 78)
      shade -= 0.19 * lower + 0.1 * navel + 0.18 * tint + 0.13 * bell(mark, 5)
      shade -= 0.14 * bell(x, 7) * bell(y + 59, 22)
      warmth = 0.28 * tint + 0.08 * bell(mark, 6) + 0.055 * hip
    } else {
      const pec = bell(u - 78, 81) * bell(y - 436, 61)
      const tint = 1 - smoothstep(Math.hypot(u - 85, y - 413), 4, 10)
      shade -= 0.22 * tint
      warmth = 0.29 * tint
      const sternum = bell(u, 13) * bell(y - 426, 49)
      relief += 30 * pec - 6 * sternum
      shade -= 0.08 * sternum + 0.1 * bell(y - 374 - 0.0015 * (u - 68) ** 2, 15) * bell(u - 69, 74)
      for (const [cy, width] of [[211, 38], [273, 42], [333, 44]]) {
        const ridge = bell(u - 38, width) * bell(y - cy, 36)
        relief += 9 * ridge
        shade += 0.065 * ridge
      }
      relief += 7 * bell(u - 100, 26) * bell(y - 235 - 0.7 * (u - 98), 90)
    }
  } else {
    const spine = bell(x, 14) * bell(y - 315, 236)
    const shoulderBlade = bell(u - 83, 58) * bell(y - 444, 73)
    relief += 9 * shoulderBlade - 6 * spine
    shade -= 0.085 * spine
    const crease = bell(x, 14) * bell(y + 48, 60)
    relief += 15 * bell(u - 64, 59) * bell(y + 33, 71) - 29 * crease
    shade -= 0.24 * crease
  }
  const fade = smoothstep(Math.abs(facing), 0.04, 0.64)
  return [facing * depth + (front ? 1 : -1) * relief * fade, 1 + (shade - 1) * fade, warmth]
}

// Index order must match the joints in attachBody.
const PELVIS = 0
const TORSO = 1
const armIndex = side => side < 0 ? 2 : 5
const legIndex = side => side < 0 ? 8 : 11

// Relax the transition loops once when building a template. Restrict
// averaging to the hip and shoulder junctions to preserve the silhouette.
function smoothJoints(positions, indices, shoulder) {
  const neighbours = new Map()
  for (let i = 0; i < positions.length; i += 3) {
    const x = Math.abs(positions[i])
    const y = positions[i + 1]
    const hip = 1 - smoothstep(Math.abs(y + 0.09), 0.044, 0.151)
    const arm = (1 - smoothstep(Math.abs(y - shoulder / 1000), 0.07, 0.15)) * smoothstep(x, 0.095, 0.14)
    if (hip || arm) neighbours.set(i, { adjacent: new Set(), amount: 0.55 * Math.max(hip, arm) })
  }
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k] * 3
      const b = indices[i + (k + 1) % 3] * 3
      neighbours.get(a)?.adjacent.add(b)
      neighbours.get(b)?.adjacent.add(a)
    }
  }
  const source = new Float32Array(positions.length)
  for (let step = 0; step < 7; step++) {
    source.set(positions)
    for (const [i, { adjacent, amount }] of neighbours) {
      if (!adjacent.size) continue
      for (let axis = 0; axis < 3; axis++) {
        let sum = 0
        for (const other of adjacent) sum += source[other + axis]
        positions[i + axis] = lerp(source[i + axis], sum / adjacent.size, amount)
      }
    }
  }
}

function bodyGeometry(D, woman) {
  const positions = []
  const colors = []
  const indices = []
  const joints = []
  const weights = []
  const profile = woman ? profiles.woman : profiles.man
  const around = woman ? 96 : 64
  const quarter = around / 4
  const sockets = woman ? 9 : 6
  const levels = woman ? 12 : 8
  const shoulder = D.shoulder[1] * 1000 + 60
  const armpit = shoulder - (woman ? 69 : 83)
  const shoulderTop = woman ? 551 : 569
  const vertex = (x, y, z, shade, a, b = a, blend = 0, warmth = 0) => {
    positions.push(x / 1000, y / 1000, z / 1000)
    colors.push(shade, shade * (1 - warmth), shade * (1 - warmth * 0.84))
    joints.push(a, b, 0, 0)
    weights.push(1 - blend, blend, 0, 0)
    return positions.length / 3 - 1
  }
  const ring = (count, fn) => Array.from({ length: count }, (_, i) => fn(i * TAU / count, i))
  const join = (low, high, reverse = false) => {
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length
      const a = low[i]
      const b = low[j]
      const c = high[i]
      const d = high[j]
      if (a == null || b == null || c == null || d == null) continue
      if (reverse) indices.push(a, c, b, c, d, b)
      else indices.push(a, b, c, c, b, d)
    }
  }

  // Leave two armholes in the upper chest. Their perimeter vertices are
  // shared with the deltoids so there is no seam even with raised arms.
  const chest = []
  const hips = []
  const bottom = -56
  const rows = []
  for (let y = bottom; y < armpit - 6; y += woman && y >= 295 && y < 406 ? 4 : 9) rows.push(y)
  for (let k = 0; k <= levels; k++) rows.push(lerp(armpit, shoulderTop, k / levels))
  for (let y = shoulderTop + 6; y < profile.at(-1)[0]; y += 7) rows.push(y)
  let previous
  for (const y of rows) {
    const [width, front, back] = sample(profile, y)
    const row = ring(around, (angle, i) => {
      const lateral = Math.abs(i % (2 * quarter) - quarter)
      if (y > armpit && y < shoulderTop && lateral < sockets) return null
      // Concentrate the front vertices at the crests without increasing
      // the density of every ring or adding overlapping detail meshes.
      const signed = angle > Math.PI ? angle - TAU : angle
      const delta = Math.abs(signed) - 0.59
      const shift = woman ? Math.sign(signed) * delta * 0.62 * bell(delta, 0.26) * bell(y - 355, 54) : 0
      const facing = Math.cos(angle - shift)
      const x = width * Math.sin(angle - shift)
      const [pz, shade, warmth] = trunk(x, y, facing, facing > 0 ? front : back, woman)
      const side = woman ? 0.13 * bell(y - 359, 71) * smoothstep(Math.abs(x), 94, 150) * smoothstep(facing, -0.5, 0.18) : 0
      const px = x * (1 + side)
      if (y < 36) {
        const leg = legIndex(x < 0 ? -1 : 1)
        const blend = smoothstep(-y, -36, 159) * smoothstep(Math.abs(x), 2, 55)
        return vertex(px, y, pz, shade, PELVIS, leg, blend, warmth)
      }
      return vertex(px, y, pz, shade, PELVIS, TORSO, smoothstep(y, 15, 225), warmth)
    })
    if (!previous) hips.push(...row)
    else join(previous, row)
    if (y >= armpit && y <= shoulderTop) chest.push(row)
    previous = row
  }

  // Work around each shoulder from the chest, across the top and down
  // the back to the armpit. Then sweep that loop along the moving arm.
  for (const side of [-1, 1]) {
    const index = armIndex(side)
    const at = (row, column) => chest[row][(around + side * (quarter + column)) % around]
    const hole = []
    for (let k = levels / 2; k < levels; k++) hole.push(at(k, -sockets))
    for (let k = -sockets; k < sockets; k++) hole.push(at(levels, k))
    for (let k = levels; k > 0; k--) hole.push(at(k, sockets))
    for (let k = sockets; k > -sockets; k--) hole.push(at(0, k))
    for (let k = 0; k < levels / 2; k++) hole.push(at(k, -sockets))
    const [upper, biceps, elbow] = D.arm.map(r => r * 1000)
    const [lower, forearm, wrist] = D.fore.map(r => r * 1000)
    const sx = D.shoulder[0] * 1000
    const splay = woman ? 0.14 : 0.11
    const length = upper + lower
    const scale = woman ? 0.78 : 1
    let last = hole
    for (let step = 1; step <= 7; step++) {
      const t = step / 7
      const loop = ring(hole.length, (a, i) => {
        const offset = hole[i] * 3
        const out = Math.sin(a)
        const outer = Math.max(0, out)
        const endX = sx + 10 + biceps * 1.07 * out
        const endY = shoulder - 96 * scale
        const endZ = -12 + Math.cos(a) * biceps * 1.19
        const blend = Math.sin(t * Math.PI)
        const x = lerp(positions[offset] * 1000, side * endX, t) + side * scale * (woman ? 38 : 26) * blend * outer
        const y = lerp(positions[offset + 1] * 1000, endY, t) + scale * (woman ? 68 : 47) * blend * outer
        const z = lerp(positions[offset + 2] * 1000, endZ, t) + scale * 10 * blend * Math.cos(a)
        return vertex(x, y, z, 1 + 0.08 * Math.min(0, out) * blend, TORSO, index, smoothstep(t, 0, 0.95))
      })
      join(loop, last, side < 0)
      last = loop
    }

    const arm = [
      [96 * scale, biceps * 1.07, biceps * 1.19], [upper * 0.52, biceps, biceps * 1.15],
      [upper * 0.79, elbow * 1.11, elbow * 1.14], [upper, elbow * 1.07, elbow * 1.06],
      [upper + lower * 0.24, forearm * 1.07, forearm * 1.16],
      [length - 53, wrist * 0.96, wrist * 1.12], [length, wrist * 0.82, wrist * 1.04],
      [length + 19, wrist * 0.51, wrist * 0.79], [length + 29, 1, 1],
    ]
    for (let j = 1; j <= 36; j++) {
      const d = lerp(arm[0][0], arm.at(-1)[0], j / 36)
      const [rx, rz] = sample(arm, d)
      const bone = d < length - 55 ? index : index + 1
      const pivot = bone === index ? upper : length
      const range = bone === index ? 95 : 30
      const loop = ring(hole.length, a => {
        const across = rx * Math.sin(a)
        const x = sx + d * Math.sin(splay) + across * Math.cos(splay)
        const y = shoulder - d * Math.cos(splay) + across * Math.sin(splay)
        const z = -12 + rz * Math.cos(a) - 5 * bell(d - upper, 34)
        return vertex(side * x, y, z, 1, bone, bone + 1, smoothstep(d, pivot - range, pivot + range))
      })
      join(loop, last, side < 0)
      last = loop
    }
  }

  // Split the pelvis loop into two leg loops. Their inside edges use
  // the same bridge vertices, traversed in opposite directions.
  const bridge = Array.from({ length: 11 }, (_, i) => {
    const t = (i + 1) / 12
    const arc = Math.sin(Math.PI * t)
    const z = lerp(positions[3 * around / 2 + 2], positions[2], t) * 1000
    return vertex(0, -56 - 54 * arc ** 0.72, z, 0.8 - arc * 0.11, PELVIS)
  })
  for (const side of [-1, 1]) {
    const leg = legIndex(side)
    const rim = Array.from({ length: around / 2 + 1 }, (_, i) => hips[(side * i + around) % around])
    let last = [...rim, ...bridge]
    const knee = 20 + D.thigh[0] * 1000
    const ankle = knee + D.shin[0] * 1000
    const [upper, joint, foot] = [D.thigh[1], D.thigh[2], D.shin[2]].map(r => r * 1000)
    const hip = D.thighX * 1000
    const thighWidth = woman ? upper * 1.12 : upper
    const legShape = [
      [136, thighWidth, upper * (woman ? 1.21 : 1.14), 0], [205, thighWidth * 0.95, thighWidth * 1.04, 1],
      ...(woman ? [[282, 83, 90, 3], [322, 71, 77, 3]] : []),
      [knee - 102, joint * 1.16, joint * 1.21, 1], [knee - 45, joint * 1.02, joint * 1.07, 3],
      [knee, joint * 0.96, joint, 5], [knee + 50, joint * 0.95, joint * 0.97, -3],
      [knee + 141, joint, joint * 1.18, -13], [knee + 234, joint * 0.88, joint * 0.98, -14],
      [ankle - 50, foot * 0.9, foot * 1.1, -8], [ankle, foot, foot * 1.08, -8],
      [ankle + 24, foot * 0.72, foot * 0.82, -7], [ankle + 34, 1, 1, -6],
    ]
    // Centre each leg's outermost point on its hip, regardless of the
    // number of vertices on the shared inside bridge.
    const startAngle = woman ? Math.PI / 2 - Math.PI * (rim.length - 1) / last.length : -5 * TAU / last.length
    for (let j = 1; j <= 56; j++) {
      const t = Math.min(1, j / 6)
      const d = 136 + Math.max(0, j - 6) * (ankle + 34 - 136) / 50
      const [rx, rz, shift] = sample(legShape, d)
      const axis = hip - 16 * smoothstep(d, 40, knee) + (woman ? 15 * bell(d - 152, 133) : 0)
      const loop = ring(last.length, (angle, i) => {
        const a = angle + startAngle
        const x = side * Math.max(1.3, axis + Math.sin(a) * rx)
        const z = shift + Math.cos(a) * rz
        if (j <= 6) {
          const start = (i < rim.length ? rim[i] : bridge[i - rim.length]) * 3
          const under = smoothstep(-z, 4, 82)
          const y = lerp(1000 * positions[start + 1], -d, t)
          const fullness = Math.sin(t * Math.PI)
          return vertex(
            lerp(1000 * positions[start], x, t) + side * fullness * 2 * Math.max(0, Math.sin(a)),
            y,
            lerp(1000 * positions[start + 2], z, t) - under * fullness * 4,
            1 - (woman ? 0 : 0.06 * t) - (i < rim.length ? 0 : 0.2 * (1 - t)),
            PELVIS, leg, lerp(weights[start / 3 * 4 + 1], 1, t),
          )
        }
        const bone = d < ankle - 55 ? leg : leg + 1
        const pivot = bone === leg ? knee : ankle
        const range = bone === leg ? 65 : 33
        const shade = 1 - 0.075 * bell(d - knee, 31) - (woman ? 0 : 0.06 * bell(d - 136, 32))
        const warmth = woman ? 0.11 * bell(d - knee, 52) * smoothstep(z, -5, 45) : 0
        return vertex(x, -d, z, shade, bone, bone + 1, smoothstep(d, pivot - range, pivot + range), warmth)
      })
      join(loop, last, side < 0)
      last = loop
    }
  }

  smoothJoints(positions, indices, shoulder)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/** Skin the shared template to this player's own joints after rigid parts are baked. */
export function attachBody(root, rig, D, look, material) {
  // Wardrobe changes never select another body. Each person has their own
  // joints, but every instance of a model shares the same bind geometry.
  const { pelvis, torso, arms, legs, woman } = rig
  if (!templates.has(woman)) templates.set(woman, bodyGeometry(D, woman))
  const bones = [pelvis, torso, ...arms.flatMap(({ arm, elbow, hand }) => [arm, elbow, hand])]
  bones.push(...legs.flatMap(({ thigh, knee, ankle }) => [thigh, knee, ankle]))
  const mesh = new THREE.SkinnedMesh(templates.get(woman), material)
  mesh.name = 'Islander body'
  mesh.castShadow = true
  pelvis.add(mesh)
  // Bind with the elbows extended. The existing rest pose bends them slightly.
  const rests = arms.map(({ elbow }) => elbow.rotation.x)
  arms.forEach(({ elbow }) => { elbow.rotation.x = 0 })
  root.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld)
  // The bind pose's bounds miss an arm raised overhead. Keep the
  // conservative bounds in pelvis space without traversing skin every frame.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.07, 0), 1.24)
  arms.forEach(({ elbow }, i) => { elbow.rotation.x = rests[i] })
  root.updateMatrixWorld(true)
  return mesh
}
