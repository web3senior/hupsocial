/**
 * @file components/island/propBuilders.js
 * @description The toon props from the retired Hup Globes scene, kept for Hup Island: sunbathers,
 * flamingos, gnomes, tents, candy and the rest, each built from simple shapes in the original
 * small "globe units" (components/island/propKit scales them to metres and supplies materials).
 * Pure three.js; nothing here renders on its own.
 */

import * as THREE from 'three'
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const UP = new THREE.Vector3(0, 1, 0)

// --- Mushrooms, shared by the island's meadow patches and the placeable decor ---

/** The top of a unit cap as [radius, height], from the rolled rim up to the crown. */
const CAP_TOP = [[1, 0.08], [0.92, 0.3], [0.68, 0.5], [0.36, 0.6], [0, 0.63]]

/**
 * Unit mushroom parts: a stem 0.4 tall with a flared foot, a domed cap of radius 1 with a rim
 * that curls under, and a spot to scatter over the cap. Lathe profiles run with the outside on the
 * right of the direction of travel, so every face points outward and the ink hull stays whole.
 */
export function mushroomShapes() {
  const lathe = (points, segments) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments)
  return {
    stem: lathe([[0, 0], [0.14, 0], [0.125, 0.06], [0.1, 0.2], [0.09, 0.4], [0, 0.4]], 12),
    cap: lathe([[0, 0.06], [0.6, 0.02], [0.9, -0.03], ...CAP_TOP], 18),
    spot: new THREE.SphereGeometry(1, 10, 6),
  }
}

/** Spot `k` on a unit cap: a flattened dot lying on the cap's surface, as a matrix in the cap's frame. */
export function mushroomSpot(k, seed = 0) {
  const r = k === 0 ? 0.12 : 0.42 + 0.3 * ((k * 0.618 + seed) % 1)
  const angle = k * 2.39996 + seed * Math.PI * 2
  let y = CAP_TOP[0][1]
  let slope = 0
  for (let i = 0; i < CAP_TOP.length - 1; i++) {
    const [r0, y0] = CAP_TOP[i]
    const [r1, y1] = CAP_TOP[i + 1]
    if (r <= r0 && r >= r1) {
      y = y0 + ((y1 - y0) * (r0 - r)) / (r0 - r1)
      slope = (y1 - y0) / (r1 - r0)
      break
    }
  }
  const normal = new THREE.Vector3(-slope * Math.cos(angle), 1, -slope * Math.sin(angle)).normalize()
  const size = k === 0 ? 0.13 : 0.09 + 0.05 * ((k * 0.37 + seed) % 1)
  return new THREE.Matrix4().compose(
    new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle)).addScaledVector(normal, 0.006),
    new THREE.Quaternion().setFromUnitVectors(UP, normal),
    new THREE.Vector3(size, size * 0.3, size),
  )
}

const canvasTexture = (draw, width = 128, height = width) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

const stripeTexture = (colors, count, horizontal = false) =>
  canvasTexture((g, size) => {
    const w = size / count
    for (let i = 0; i < count; i++) {
      g.fillStyle = colors[i % colors.length]
      if (horizontal) g.fillRect(0, i * w, size, w + 1)
      else g.fillRect(i * w, 0, w + 1, size)
    }
  })

const swirlTexture = (a, b) =>
  canvasTexture((g, size) => {
    g.fillStyle = a
    g.fillRect(0, 0, size, size)
    g.strokeStyle = b
    g.lineWidth = size * 0.08
    g.beginPath()
    for (let t = 0; t < 1; t += 0.005) {
      const angle = t * Math.PI * 7
      const r = t * size * 0.5
      const x = size / 2 + Math.cos(angle) * r
      const y = size / 2 + Math.sin(angle) * r
      if (t === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  })

// The LUKSO mark (the same path as config/chainIcons), extruded for the LUKSO Logo decor.
// Parsed once per page; every logo placed shares the shapes.
const LUKSO_MARK_PATH = 'M27.6553 6.05588L18.3339 0.712379C16.6833 -0.23746 14.6428 -0.23746 12.9922 0.712379L3.67087 6.05588C2.02027 7.00572 1 8.75682 1 10.6512V21.3435C1 23.2379 2.02027 24.989 3.67087 25.9388L12.9922 31.2876C14.6428 32.2375 16.6833 32.2375 18.3339 31.2876L27.6553 25.9388C29.3059 24.989 30.3261 23.2379 30.3261 21.3435V10.6512C30.3261 8.75682 29.3112 7.00572 27.6553 6.05588ZM23.0614 17.0613L20.289 21.8317C19.9097 22.4897 19.2046 22.893 18.4408 22.893H12.8907C12.1268 22.893 11.4217 22.4897 11.0425 21.8317L8.26476 17.0613C7.8855 16.4033 7.8855 15.5967 8.26476 14.9387L11.0371 10.1683C11.4164 9.51032 12.1215 9.10704 12.8854 9.10704H18.4301C19.1939 9.10704 19.8991 9.51032 20.2783 10.1683L23.0507 14.9387C23.4406 15.5967 23.4406 16.4033 23.0614 17.0613Z'

let luksoShapes = null

const luksoMarkShapes = () => {
  if (!luksoShapes) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="${LUKSO_MARK_PATH}"/></svg>`
    luksoShapes = new SVGLoader().parse(svg).paths.flatMap((path) => SVGLoader.createShapes(path))
  }
  return luksoShapes
}

// The UP! mark (components/achievements/UniversalProfileIcon), extruded for the UP Logo decor;
// the lettering is cut out of the tile (evenodd), so it shows as holes.
const UP_MARK_PATH = 'M12 2h40a10 10 0 0 1 10 10v40a10 10 0 0 1-10 10H12A10 10 0 0 1 2 52V12A10 10 0 0 1 12 2ZM8 21v15c0 7 4 11 11 11s11-4 11-11V21h-7v15c0 3-1 5-4 5s-4-2-4-5V21H8Zm26 0v26h6v-8h3c6 0 9-3 9-9s-3-9-9-9h-9Zm6 6h3c2 0 3 1 3 3s-1 3-3 3h-3v-6Zm14-6 1 17h3l1-17h-5Zm2.5 20a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'

let upShapes = null

const upMarkShapes = () => {
  if (!upShapes) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill-rule="evenodd" d="${UP_MARK_PATH}"/></svg>`
    upShapes = new SVGLoader().parse(svg).paths.flatMap((path) => SVGLoader.createShapes(path))
  }
  return upShapes
}

// --- Props ---

/**
 * Every prop and decor piece a globe can hold, as builders keyed by type: each takes a prop
 * (`variant`, `rotation`, …) and returns a THREE.Group in globe units, standing on y = 0. The
 * scene supplies its materials and helpers, so the scene that holds them supplies its own toon
 * materials (components/island/propKit does, for the decorating kit and the beach's sunbathers).
 *
 * @param {Object} kit
 * @param {Function} kit.mesh `(geometry, material, { cast, receive, outline })` → THREE.Mesh
 * @param {Function} kit.toon `(color, { map, side, flat, emissive, vertexColors })` → material
 * @param {Function} kit.glow `(color)` → unlit material
 * @param {Object} kit.palette the biome palette (accent, foliage, foliageDark, ground, shore, trunk)
 * @param {Function} kit.random returns the current random stream (`.range(a, b)`)
 * @param {Array} kit.animators per-frame `(time, delta) => void` callbacks are pushed here
 * @param {Array} kit.pointLights lamps that should glow at night are pushed here
 * @param {boolean} kit.night whether the scene is lit for night
 */
export function createPropBuilders({ mesh, toon, glow, palette, random, animators, pointLights, night }) {
  const P = palette
  const leafGeometry = (length, width) => {
    const geometry = new THREE.PlaneGeometry(length, width, 8, 2)
    geometry.translate(length / 2, 0, 0)
    geometry.rotateX(-Math.PI / 2)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const t = x / length
      // A saw edge along the frond, like palm leaflets
      const saw = 1 - 0.35 * Math.abs(Math.sin(t * Math.PI * 7))
      const taper = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.8) * saw
      const zz = z * taper
      pos.setZ(i, zz)
      pos.setY(i, -0.95 * length * t * t + 0.3 * length * t - Math.abs(zz) * 0.6)
    }
    geometry.computeVertexNormals()
    return geometry
  }

  // A rounded rod between two points, for legs, arms and stalks
  const rod = (group, from, to, radius, material, options) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const part = mesh(new THREE.CapsuleGeometry(radius, Math.max(0.0005, dir.length()), 3, 8), material, options)
    part.position.copy(a).add(b).multiplyScalar(0.5)
    part.quaternion.setFromUnitVectors(UP, dir.normalize())
    group.add(part)
    return part
  }

  // Sunbathers lie along x on a striped towel, head toward -x, one knee raised so the figure
  // still reads from the camera's low angle. The girl is propped up on her elbows with long hair
  // down her back, a two-piece and a sun hat beside her; the boy lies flat on a rolled pillow in
  // trunks, hands folded behind his head. Skin, hair and swimwear colours follow the variant.
  const sunbatherFigure = (prop, boy, walking = false) => {
    const g = new THREE.Group()
    const skins = ['#f6d0b1', '#d9a07a', '#a9714f']
    const suits = boy ? ['#3f7be0', '#2fb38a', '#ff7a45'] : [P.accent, '#ff5b8a', '#4f8cff']
    const hairs = boy ? ['#3a2a20', '#d9a54a', '#1f1a1c'] : ['#6b3f26', '#f2c66d', '#2b2024']
    const skin = toon(skins[prop.variant % 3])
    const blackSuit = walking && !boy && prop.variant === 1
    const suit = toon(blackSuit ? '#292329' : suits[(prop.variant + 1) % 3])
    const hair = toon(blackSuit ? '#382720' : hairs[(prop.variant + 2) % 3])
    // A capsule between two points, for limbs and bodies
    const limb = (from, to, radius, material = skin, widen = 1, outline = true) => {
      const a = new THREE.Vector3(...from)
      const b = new THREE.Vector3(...to)
      const dir = b.clone().sub(a)
      const part = mesh(new THREE.CapsuleGeometry(radius, Math.max(0.001, dir.length()), 4, 10), material, { outline })
      part.position.copy(a).add(b).multiplyScalar(0.5)
      part.quaternion.setFromUnitVectors(UP, dir.normalize())
      part.scale.z = widen
      g.add(part)
      return part
    }
    const ball = (radius, at, material, squash = [1, 1, 1], outline = true) => {
      // Smooth enough for a head seen up close on the island
      const part = mesh(new THREE.SphereGeometry(radius, 22, 16), material, { outline })
      part.position.set(...at)
      part.scale.set(...squash)
      g.add(part)
      return part
    }

    if (!walking) {
      const towel = mesh(new THREE.BoxGeometry(0.2, 0.003, 0.08), toon('#ffffff', { map: stripeTexture([suits[prop.variant % 3], '#ffffff'], 7, true) }), { cast: false, receive: true, outline: false })
      towel.position.y = 0.0015
      g.add(towel)
      if (boy) limb([-0.084, 0.008, -0.024], [-0.084, 0.008, 0.024], 0.0075, toon('#ffffff'))

      // Legs: one straight, one knee up
      limb([-0.002, 0.012, -0.0075], [0.038, 0.009, -0.008], 0.0072)
      limb([0.038, 0.009, -0.008], [0.076, 0.006, -0.009], 0.0056)
      ball(0.0056, [0.081, 0.009, -0.009], skin, [1.45, 0.75, 0.95])
      limb([-0.002, 0.012, 0.0075], [0.029, 0.044, 0.009], 0.0072)
      limb([0.029, 0.044, 0.009], [0.055, 0.0065, 0.01], 0.0056)
      ball(0.0056, [0.06, 0.007, 0.01], skin, [1.45, 0.75, 0.95])
    }

    if (boy) {
      // Head on the pillow, face up; short hair over the crown and the back
      const head = ball(0.014, [-0.076, 0.024, 0], skin)
      const crown = mesh(new THREE.SphereGeometry(0.0148, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair)
      crown.rotation.z = Math.PI * 0.75
      crown.position.copy(head.position)
      g.add(crown)
      const shades = toon('#23344b')
      limb([-0.078, 0.038, -0.005], [-0.078, 0.038, 0.005], 0.0013, shades)
      for (const side of [-1, 1]) {
        ball(0.005, [-0.078, 0.037, side * 0.006], shades, [0.84, 0.4, 1.15])
        limb([-0.078, 0.036, side * 0.01], [-0.082, 0.028, side * 0.013], 0.0013, shades)
      }
      ball(0.0032, [-0.072, 0.037, 0], skin, [1.1, 0.8, 0.8])
      limb([-0.064, 0.019, 0], [-0.056, 0.017, 0], 0.0055)
      // Broad chest, trunks
      ball(0.02, [-0.044, 0.017, 0], skin, [1.18, 0.63, 1])
      ball(0.016, [-0.024, 0.015, 0], skin, [1.25, 0.67, 0.88])
      ball(0.016, [-0.006, 0.015, 0], suit, [1, 0.73, 1.04])
      ball(0.015, [-0.015, 0.015, 0], toon('#fff4d9'), [0.22, 0.76, 1.02])
      if (!walking) {
        limb([-0.005, 0.014, -0.008], [0.013, 0.012, -0.008], 0.0084, suit)
        limb([-0.005, 0.016, 0.008], [0.01, 0.025, 0.0085], 0.0086, suit)
        // Hands folded behind his head
        ;[-1, 1].forEach((side) => {
          limb([-0.05, 0.017, side * 0.019], [-0.084, 0.021, side * 0.027], 0.005)
          limb([-0.084, 0.021, side * 0.027], [-0.086, 0.013, side * 0.007], 0.0045)
        })
      }
    } else {
      // Propped up on her elbows like a beach poster, head tipped back to the sun: an hourglass
      // body (full hips, narrow waist), long wavy hair falling down her back onto the towel with
      // locks framing her face, sunglasses with a glint, blush and lips, a two-piece
      const blush = toon('#ff9fb0')
      limb([-0.012, 0.0145, 0], [0.001, 0.0145, 0], 0.0128, skin, 1.45)
      limb([-0.016, 0.017, 0], [-0.03, 0.023, 0], 0.0094, skin, 1.08)
      limb([-0.033, 0.026, 0], [-0.05, 0.035, 0], 0.0118, skin, 1.28)
      limb([-0.053, 0.038, 0], [-0.059, 0.044, 0], 0.0048)
      const head = ball(0.0132, [-0.066, 0.051, 0], skin)
      const crown = mesh(new THREE.SphereGeometry(0.0146, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), hair)
      crown.rotation.z = Math.PI * 0.62
      crown.position.copy(head.position)
      g.add(crown)
      // The cascade: soft lumps from the crown down her back, spreading where it meets the towel
      ;[
        [-0.074, 0.047, 0.0115, [1, 1, 1.25]],
        [-0.079, 0.038, 0.0118, [0.95, 1, 1.32]],
        [-0.083, 0.028, 0.0122, [1, 0.95, 1.38]],
        [-0.087, 0.018, 0.0128, [1.1, 0.85, 1.45]],
        [-0.092, 0.009, 0.0135, [1.35, 0.42, 1.55]],
        [-0.102, 0.006, 0.0115, [1.3, 0.35, 1.3]],
      ].forEach(([x, y, r, squash], i) => {
        // No outline on the lumps, so the hair reads as one flow rather than beads on a string
        const lock = mesh(new THREE.SphereGeometry(r, 16, 12), hair, { outline: false })
        lock.position.set(x, y, (i % 2 ? 1 : -1) * 0.0012)
        if (walking) {
          lock.position.set(-0.078 + i * 0.003, 0.049 - i * 0.007, lock.position.z)
          lock.scale.set(0.85, 1, 1.25)
        } else {
          lock.scale.set(...squash)
        }
        lock.rotation.z = 0.35
        g.add(lock)
      })
      // Locks falling past her cheeks
      ;[-1, 1].forEach((side) => limb([-0.068, 0.058, side * 0.0118], [-0.07, 0.04, side * 0.0135], 0.0038, hair))
      // Face: small cat-eye sunglasses lying flat on her face (no ink rings on the little details,
      // or they turn into goggles), a soft nose, blush and a smile
      const lens = toon('#4a3346')
      ball(0.0019, [-0.0538, 0.0582, 0], skin, [1, 0.85, 0.9], false)
      ;[-1, 1].forEach((side) => {
        // A lens: a flattened, slightly tilted oval hugging the face
        const glass = ball(0.0034, [-0.0581, 0.0622, side * 0.0052], lens, [0.55, 0.42, 1.12], false)
        glass.rotation.x = side * 0.25
        ball(0.0008, [-0.0566, 0.0634, side * 0.0052 - 0.0011], toon('#ffffff'), [0.6, 0.5, 1], false)
        ball(0.0024, [-0.0559, 0.0556, side * 0.0078], blush, [0.8, 0.3, 1], false)
      })
      // The bridge between the lenses
      limb([-0.0574, 0.0628, -0.0016], [-0.0574, 0.0628, 0.0016], 0.0006, lens, 1, false)
      // Lips: a soft pink smile
      ball(0.0016, [-0.0532, 0.0538, 0], toon('#e86a86'), [0.9, 0.55, 1.8], false)
      // Two-piece: cups on the raised chest, a thin band between and over the shoulders
      ;[-1, 1].forEach((side) => {
        ball(0.0068, [-0.043, 0.0375, side * 0.0071], suit, [1, 0.8, 1])
        limb([-0.046, 0.0412, side * 0.0072], [-0.052, 0.037, side * 0.0125], 0.0011, suit)
      })
      limb([-0.043, 0.0372, -0.012], [-0.043, 0.0372, 0.012], 0.0017, suit)
      // High-cut bottoms: a thin strap around the hips and a V front narrowing toward the legs
      const strap = mesh(new THREE.TorusGeometry(0.0131, 0.0011, 6, 28), suit, { outline: false })
      strap.rotation.y = Math.PI / 2
      strap.scale.set(1.46, 1, 1)
      strap.position.set(-0.009, 0.0145, 0)
      g.add(strap)
      const front = mesh(new THREE.ConeGeometry(0.0118, 0.017, 16), suit)
      front.rotation.z = -Math.PI / 2
      front.scale.set(0.42, 1, 1.42)
      front.position.set(-0.0005, 0.0222, 0)
      g.add(front)
      if (!walking) {
        // Arms back, elbows on the towel, forearms flat, hands resting
        ;[-1, 1].forEach((side) => {
          limb([-0.047, 0.032, side * 0.0165], [-0.061, 0.007, side * 0.024], 0.0043)
          limb([-0.061, 0.007, side * 0.024], [-0.042, 0.005, side * 0.027], 0.0038)
          ball(0.0042, [-0.0395, 0.005, side * 0.0272], skin, [1.35, 0.6, 1])
        })
        // Flip-flops at the foot of the towel
        ;[-1, 1].forEach((side) => {
          const sole = mesh(new THREE.CapsuleGeometry(0.0048, 0.01, 3, 8), toon(suits[(prop.variant + 2) % 3]), { outline: false })
          sole.rotation.set(Math.PI / 2, 0, Math.PI / 2 + side * 0.25)
          sole.scale.set(1, 1, 0.35)
          sole.position.set(0.108, 0.0015, side * 0.012)
          g.add(sole)
        })
      }

    }

    if (walking) {
      if (blackSuit) ball(0.008, [-0.078, 0.061, 0], hair, [0.95, 1, 1.05], false)
      if (!boy) {
        // Still in the lying sculpt's frame: once stood up, world up here is (-0.867, 0.498) and
        // her face looks along (0.498, 0.867)
        const quiet = { outline: false, cast: false }
        // A puka-shell necklace round the neck, with a pink shell at the front
        const neck = new THREE.Vector3(-0.006, 0.006, 0).normalize()
        const necklace = mesh(new THREE.TorusGeometry(0.0057, 0.0007, 6, 24), toon('#fff6e0'), quiet)
        necklace.position.set(-0.0545, 0.0395, 0)
        necklace.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), neck)
        g.add(necklace)
        ball(0.0014, [-0.0503, 0.0425, 0], toon('#ff9fb0'), [1, 1, 0.7], false)
        if (blackSuit) {
          // A hibiscus tucked behind her ear, beside the bun
          const petals = []
          for (let k = 0; k < 5; k++) {
            const petal = new THREE.SphereGeometry(0.0024, 8, 6)
            petal.scale(1, 0.7, 0.45)
            petal.translate(0.0026, 0, 0)
            petal.rotateZ((k / 5) * Math.PI * 2)
            petals.push(petal)
          }
          const flower = mesh(mergeGeometries(petals), toon('#ff6f91'), quiet)
          flower.position.set(-0.0722, 0.0523, 0.0148)
          g.add(flower)
          ball(0.0012, [-0.0722, 0.0523, 0.0158], toon('#ffd84a'), [1, 1, 1], false)
        } else {
          // A wide straw sun hat, tipped back a little, with a ribbon in her swimsuit's colour
          const straw = toon('#f1d38a')
          const tilt = 1.25
          const brim = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.0022, 24), straw)
          brim.position.set(-0.0759, 0.0549, 0)
          brim.rotation.z = tilt
          g.add(brim)
          const crownTop = mesh(new THREE.CylinderGeometry(0.0112, 0.0128, 0.0095, 18), straw)
          crownTop.position.set(-0.0805, 0.0564, 0)
          crownTop.rotation.z = tilt
          g.add(crownTop)
          const ribbon = mesh(new THREE.CylinderGeometry(0.0131, 0.0131, 0.0028, 18), suit, quiet)
          ribbon.position.set(-0.0777, 0.0555, 0)
          ribbon.rotation.z = tilt
          g.add(ribbon)
        }
      }
      // Turn the original sculpt upright around the pelvis and face local +Z.
      const figure = new THREE.Group()
      const torso = new THREE.Group()
      torso.add(g)
      g.position.set(0.005, -0.0145, 0)
      torso.rotation.order = 'YXZ'
      torso.rotation.set(0, -Math.PI / 2, boy ? -Math.PI / 2 : -1.05)
      figure.add(torso)
      const hips = new THREE.Group()
      hips.position.y = 0.082
      hips.add(figure)
      const walker = new THREE.Group()
      walker.add(hips)
      const gait = []
      for (const side of [-1, 1]) {
        const thigh = new THREE.Group()
        thigh.position.x = side * 0.008
        figure.add(thigh)
        rod(thigh, [0, 0, 0], [0, -0.038, 0], 0.0072, skin)
        if (boy) rod(thigh, [0, 0, 0], [0, -0.016, 0], 0.0086, suit)
        const knee = new THREE.Group()
        knee.position.y = -0.038
        thigh.add(knee)
        rod(knee, [0, 0, 0], [0, -0.037, 0], 0.0056, skin)
        rod(knee, [0, -0.038, 0], [0, -0.038, 0.009], 0.0048, skin)
        const arm = new THREE.Group()
        arm.position.set(side * (boy ? 0.018 : 0.015), boy ? 0.046 : 0.049, 0)
        figure.add(arm)
        rod(arm, [0, 0, 0], [side * 0.003, -0.026, -0.002], 0.0048, skin)
        rod(arm, [side * 0.003, -0.026, -0.002], [side * 0.003, -0.049, 0.006], 0.0041, skin)
        // Round knee and elbow joints so the limbs bend without a seam, and a hand at the wrist
        const joint = { outline: false, cast: false }
        knee.add(mesh(new THREE.SphereGeometry(0.0058, 12, 10), skin, joint))
        const elbow = mesh(new THREE.SphereGeometry(0.0047, 12, 10), skin, joint)
        elbow.position.set(side * 0.003, -0.026, -0.002)
        arm.add(elbow)
        const hand = mesh(new THREE.SphereGeometry(0.0047, 12, 10), skin, { cast: false })
        hand.position.set(side * 0.003, -0.0525, 0.0072)
        hand.scale.set(0.75, 1.2, 1)
        arm.add(hand)
        // Flip-flops: a sole under the foot and a V strap from the toes
        const thong = toon(suits[(prop.variant + 2) % 3])
        const sole = mesh(new THREE.CylinderGeometry(1, 1, 1, 16), thong, joint)
        sole.scale.set(0.0058, 0.0018, 0.012)
        sole.position.set(0, -0.0437, 0.0045)
        knee.add(sole)
        for (const toe of [-1, 1]) rod(knee, [0, -0.0405, 0.0115], [toe * 0.0052, -0.0425, 0.002], 0.0009, thong, joint)
        if (!boy && side === 1) {
          // A gold bangle on one wrist
          const bangle = mesh(new THREE.TorusGeometry(0.0047, 0.0009, 6, 18), toon('#f4c95d', { emissive: '#5a3a08' }), joint)
          bangle.position.set(side * 0.003, -0.0455, 0.0043)
          bangle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -0.023, 0.008).normalize())
          arm.add(bangle)
        }
        gait.push({ side, thigh, knee, arm })
      }
      // A beach wrap knotted at her hip, open over one leg so she can stride, swaying as she walks
      let wrap = null
      if (!boy) {
        const sarongColor = ['#fff1dc', '#ff9cc2', '#7fd6f2'][prop.variant % 3]
        const print = toon('#ffffff', { map: stripeTexture([sarongColor, blackSuit ? '#ff6f91' : '#ffffff'], 10), side: THREE.DoubleSide })
        wrap = new THREE.Group()
        wrap.position.y = -0.012
        figure.add(wrap)
        const skirt = mesh(new THREE.CylinderGeometry(1, 1.3, 1, 28, 1, true, 0.25 + Math.PI * 0.125, Math.PI * 1.75), print)
        skirt.scale.set(0.0205, 0.03, 0.016)
        wrap.add(skirt)
        const tie = toon(sarongColor)
        const knot = mesh(new THREE.SphereGeometry(0.0034, 10, 8), tie, { cast: false })
        knot.position.set(0.0172, 0.0122, 0.0085)
        wrap.add(knot)
        rod(wrap, [0.0175, 0.011, 0.009], [0.0205, -0.002, 0.0115], 0.0015, tie, { outline: false, cast: false })
        rod(wrap, [0.017, 0.011, 0.0095], [0.0158, 0.0005, 0.0138], 0.0014, tie, { outline: false, cast: false })
      }
      const offset = random().range(0, Math.PI * 2)
      animators.push((time) => {
        const phase = time * 4.3 + offset
        hips.position.y = 0.08 + 0.002 * Math.cos(phase * 2)
        figure.rotation.y = Math.sin(phase) * 0.065
        if (wrap) wrap.rotation.y = Math.sin(phase - 0.6) * 0.07
        gait.forEach(({ side, thigh, knee, arm }) => {
          const swing = Math.sin(phase) * side
          thigh.rotation.x = swing * 0.43
          knee.rotation.x = Math.max(0, -side * Math.cos(phase)) * 0.52
          arm.rotation.x = -swing * 0.32
        })
      })
      walker.scale.setScalar(1.15)
      return walker
    }

    // Her sun hat on the sand beside the towel
    if (!boy) {
      const straw = toon('#f1d38a')
      const brim = mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.0025, 20), straw)
      brim.position.set(-0.052, 0.0013, 0.056)
      g.add(brim)
      const top = mesh(new THREE.CylinderGeometry(0.0105, 0.0115, 0.009, 16), straw)
      top.position.set(-0.052, 0.0068, 0.056)
      g.add(top)
      const ribbon = mesh(new THREE.CylinderGeometry(0.0117, 0.0117, 0.0028, 16), suit, { outline: false })
      ribbon.position.set(-0.052, 0.004, 0.056)
      g.add(ribbon)
    }
    // Her own beach umbrella, planted behind the towel, when the beach has none to lie under
    if (prop.umbrella) {
      const shade = builders.umbrella()
      shade.scale.setScalar(1 / 1.15)
      shade.position.set(-0.012, 0, -0.074)
      g.add(shade)
    }
    // A touch larger than life, so the figure reads at globe size
    g.scale.setScalar(1.15)
    return g
  }

  // A logo planted in the beach like a sign: the bottom fifth sunk into a little mound of sand,
  // leaning a touch. `core` puts a white sheet inside the extrusion so cut-out letters read white.
  // The SVG's y runs down, so half a turn about x stands it upright with its lettering readable.
  const plantedMark = (prop, shapes, scale, color, core) => {
    const g = new THREE.Group()
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: 0.025 / scale, bevelEnabled: true, bevelThickness: 0.004 / scale, bevelSize: 0.0035 / scale, bevelSegments: 3, curveSegments: 10,
    })
    geometry.center()
    geometry.computeBoundingBox()
    const height = (geometry.boundingBox.max.y - geometry.boundingBox.min.y) * scale
    const mark = mesh(geometry, toon(color))
    mark.rotation.x = Math.PI
    mark.scale.setScalar(scale)
    const lean = new THREE.Group()
    lean.add(mark)
    if (core) {
      // Just under each face, so the cut-out letters are shallow and read white from any side
      ;[-1, 1].forEach((face) => {
        const sheet = mesh(new THREE.BoxGeometry(height * 0.88, height * 0.88, 0.002), toon('#ffffff'), { outline: false })
        sheet.position.z = face * 0.0095
        lean.add(sheet)
      })
    }
    // Sunk by a fifth of its height, tipped back a little and to one side by the variant
    lean.position.y = height * 0.5 - height * 0.2
    lean.rotation.set(-0.12, 0, (prop.variant - 1) * 0.07)
    g.add(lean)
    const mound = mesh(new THREE.SphereGeometry(0.034, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(P.ground))
    mound.scale.set(1.25, 0.32, 0.8)
    g.add(mound)
    return g
  }

  const builders = {
    palm: (prop) => {
      const g = new THREE.Group()
      const height = 0.42 + prop.variant * 0.03
      const lean = (prop.variant - 1) * 0.05 + 0.05
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height * 0.55, 0), new THREE.Vector3(lean, height, 0))
      const segments = 7
      const dark = new THREE.Color(P.trunk).multiplyScalar(0.82).getStyle()
      for (let i = 0; i < segments; i++) {
        const p0 = curve.getPoint(i / segments)
        const p1 = curve.getPoint((i + 1) / segments)
        const dir = p1.clone().sub(p0)
        const length = dir.length()
        const r0 = 0.024 * (1 - (i / segments) * 0.35)
        const seg = mesh(new THREE.CylinderGeometry(r0 * 0.88, r0 * 1.08, length * 1.04, 8), toon(i % 2 ? P.trunk : dark, { flat: true }))
        seg.position.copy(p0).add(p1).multiplyScalar(0.5)
        seg.quaternion.setFromUnitVectors(UP, dir.normalize())
        g.add(seg)
      }
      const top = curve.getPoint(1)
      const fronds = 9
      for (let i = 0; i < fronds; i++) {
        const leaf = mesh(leafGeometry(0.2 + random().range(-0.02, 0.03), 0.08), toon(i % 2 ? P.foliage : P.foliageDark, { side: THREE.DoubleSide }))
        leaf.position.copy(top)
        leaf.rotation.y = (i / fronds) * Math.PI * 2 + random().range(-0.2, 0.2)
        leaf.rotation.z = random().range(-0.1, 0.2)
        g.add(leaf)
      }
      for (let i = 0; i < 3; i++) {
        const nut = mesh(new THREE.SphereGeometry(0.016, 8, 6), toon('#8a5a36'))
        const a = (i / 3) * Math.PI * 2
        nut.position.set(top.x + Math.cos(a) * 0.018, top.y - 0.018, top.z + Math.sin(a) * 0.018)
        g.add(nut)
      }
      return g
    },
    maple: (prop) => {
      const g = new THREE.Group()
      const trunk = mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.2, 7), toon(P.trunk, { flat: true }))
      trunk.position.y = 0.1
      g.add(trunk)
      for (const side of [-1, 1]) {
        rod(g, [0, 0.105, 0], [side * 0.052, 0.215, side * 0.023], 0.009, toon(P.trunk))
      }
      for (let i = 0; i < 5; i++) {
        const blob = mesh(new THREE.IcosahedronGeometry(0.065 + random().range(0, 0.025), 1), toon(i % 2 ? P.foliage : P.foliageDark, { flat: true }))
        const a = (i / 5) * Math.PI * 2
        blob.position.set(i === 4 ? 0 : Math.cos(a) * 0.05, 0.23 + (i === 4 ? 0.06 : random().range(-0.02, 0.03)), i === 4 ? 0 : Math.sin(a) * 0.05)
        g.add(blob)
      }
      g.scale.setScalar(0.95 + prop.variant * 0.06)
      return g
    },
    pine: () => {
      const g = new THREE.Group()
      const trunk = mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.07, 6), toon(P.trunk))
      trunk.position.y = 0.035
      g.add(trunk)
      ;[[0.095, 0.12, 0.11], [0.075, 0.1, 0.18], [0.052, 0.085, 0.245]].forEach(([r, h, y]) => {
        const tier = mesh(new THREE.ConeGeometry(r, h, 8), toon(P.foliage, { flat: true }))
        tier.rotation.y = y * 8
        tier.position.y = y
        g.add(tier)
        const cap = mesh(new THREE.ConeGeometry(r * 0.62, h * 0.42, 8), toon('#ffffff', { flat: true }))
        cap.position.y = y + h * 0.3
        g.add(cap)
      })
      return g
    },
    cactus: (prop) => {
      const g = new THREE.Group()
      const green = toon(P.foliage)
      const body = mesh(new THREE.CapsuleGeometry(0.028, 0.18, 4, 10), green)
      body.position.y = 0.12
      g.add(body)
      for (let i = 0; i < Math.min(prop.variant + 1, 2); i++) {
        const side = i === 0 ? 1 : -1
        const elbow = mesh(new THREE.CapsuleGeometry(0.017, 0.045, 4, 8), green)
        elbow.rotation.z = Math.PI / 2
        elbow.position.set(side * 0.045, 0.09 + i * 0.04, 0)
        g.add(elbow)
        const up = mesh(new THREE.CapsuleGeometry(0.017, 0.055, 4, 8), green)
        up.position.set(side * 0.07, 0.13 + i * 0.04, 0)
        g.add(up)
      }
      const flower = mesh(new THREE.SphereGeometry(0.016, 8, 6), toon(P.accent))
      flower.position.y = 0.24
      g.add(flower)
      return g
    },
    lollipop: (prop) => {
      const g = new THREE.Group()
      const stick = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.24, 6), toon('#ffffff'))
      stick.position.y = 0.12
      g.add(stick)
      const face = toon('#ffffff', { map: swirlTexture(P.foliage, prop.variant === 2 ? P.accent : '#ffffff') })
      const candy = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.022, 28), [toon(P.foliage), face, face])
      candy.rotation.x = Math.PI / 2
      candy.position.y = 0.27
      g.add(candy)
      return g
    },
    umbrella: () => {
      const g = new THREE.Group()
      const pole = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.26, 6), toon('#ffffff'))
      pole.position.y = 0.13
      g.add(pole)
      const canopy = mesh(new THREE.ConeGeometry(0.13, 0.06, 8, 1, true), toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 8), side: THREE.DoubleSide }))
      canopy.position.y = 0.255
      g.add(canopy)
      const tip = mesh(new THREE.SphereGeometry(0.01, 8, 6), toon(P.accent))
      tip.position.y = 0.29
      g.add(tip)
      g.rotation.z = 0.12
      return g
    },
    deckChair: () => {
      const g = new THREE.Group()
      const wood = toon('#e9c9a0', { flat: true })
      const fabric = toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 6), side: THREE.DoubleSide })
      const seat = mesh(new THREE.PlaneGeometry(0.1, 0.07), fabric)
      seat.rotation.x = -Math.PI / 2
      seat.position.set(0, 0.035, 0)
      g.add(seat)
      // The back hinges at the rear of the seat and leans away from it
      const hinge = new THREE.Group()
      hinge.position.set(-0.05, 0.035, 0)
      hinge.rotation.z = 0.6
      const back = mesh(new THREE.PlaneGeometry(0.07, 0.09), fabric)
      back.rotation.y = Math.PI / 2
      back.position.y = 0.045
      hinge.add(back)
      g.add(hinge)
      ;[[0.045, 0.032], [0.045, -0.032], [-0.075, 0.032], [-0.075, -0.032]].forEach(([x, z]) => {
        const leg = mesh(new THREE.BoxGeometry(0.007, 0.045, 0.007), wood)
        leg.position.set(x, 0.0225, z)
        g.add(leg)
      })
      return g
    },
    surfboard: () => {
      const g = new THREE.Group()
      const board = mesh(new THREE.CapsuleGeometry(0.026, 0.13, 4, 12), toon('#ffffff', { map: stripeTexture(['#8fe3d0', '#8fe3d0', '#8fe3d0', '#ffd23f', '#ff7a6b', '#8fe3d0', '#8fe3d0', '#8fe3d0'], 8, true) }))
      board.scale.z = 0.24
      board.position.y = 0.08
      board.rotation.z = 0.08
      g.add(board)
      return g
    },
    sandcastle: () => {
      const g = new THREE.Group()
      const sand = toon(new THREE.Color(P.shore).multiplyScalar(0.97).getStyle(), { flat: true })
      const base = mesh(new THREE.BoxGeometry(0.13, 0.045, 0.09), sand)
      base.position.y = 0.0225
      g.add(base)
      ;[[-0.05, -0.037], [0.05, -0.037], [-0.05, 0.037], [0.05, 0.037]].forEach(([x, z]) => {
        const tower = mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.085, 8), sand)
        tower.position.set(x, 0.0425, z)
        g.add(tower)
        for (let i = 0; i < 4; i++) {
          const crenel = mesh(new THREE.BoxGeometry(0.009, 0.011, 0.009), sand)
          const a = (i / 4) * Math.PI * 2
          crenel.position.set(x + Math.cos(a) * 0.014, 0.09, z + Math.sin(a) * 0.014)
          g.add(crenel)
        }
      })
      const keep = mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.12, 8), sand)
      keep.position.y = 0.06
      g.add(keep)
      const roof = mesh(new THREE.ConeGeometry(0.03, 0.04, 8), sand)
      roof.position.y = 0.14
      g.add(roof)
      ;[-1, 1].forEach((side) => {
        const window = mesh(new THREE.BoxGeometry(0.008, 0.012, 0.004), toon('#8a6a4a'), { cast: false })
        window.position.set(side * 0.01, 0.08, 0.029)
        g.add(window)
      })
      const pole = mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 4), toon('#ffffff'))
      pole.position.y = 0.18
      g.add(pole)
      const flag = mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.03, -0.009), new THREE.Vector2(0, -0.018)])), toon(P.accent, { side: THREE.DoubleSide }))
      flag.position.set(0, 0.205, 0)
      g.add(flag)
      animators.push((t) => { flag.rotation.y = Math.sin(t * 3) * 0.3 })
      return g
    },
    drink: () => {
      const g = new THREE.Group()
      const table = mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.045, 10), toon('#ffffff'))
      table.position.y = 0.0225
      g.add(table)
      const nut = mesh(new THREE.SphereGeometry(0.024, 12, 10), toon('#7fc47a'))
      nut.position.y = 0.066
      g.add(nut)
      const straw = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 5), toon(P.accent))
      straw.position.set(0.008, 0.095, 0)
      straw.rotation.z = -0.35
      g.add(straw)
      const brolly = mesh(new THREE.ConeGeometry(0.018, 0.01, 6), toon(P.accent, { flat: true }))
      brolly.position.set(-0.01, 0.1, 0)
      g.add(brolly)
      return g
    },
    beachBall: () => {
      const g = new THREE.Group()
      const ball = mesh(new THREE.SphereGeometry(0.028, 20, 14), toon('#ffffff', { map: stripeTexture(['#ff6b6b', '#ffffff', '#4fb6ff', '#ffffff', '#ffd23f', '#ffffff'], 6) }))
      ball.position.y = 0.028
      ball.rotation.z = 0.5
      g.add(ball)
      // The white caps where the panels meet, as on a real beach ball
      ;[1, -1].forEach((pole) => {
        const cap = mesh(new THREE.SphereGeometry(0.0285, 20, 6, 0, Math.PI * 2, 0, 0.32), toon('#ffffff'), { outline: false })
        cap.rotation.x = pole < 0 ? Math.PI : 0
        ball.add(cap)
      })
      return g
    },
    crab: () => {
      // Facing +x: a domed shell on a flat belly, three jointed legs a side, raised pincers that
      // snap now and then, and eyes on stalks. Takes nothing from `rng`.
      const g = new THREE.Group()
      const red = toon('#ff5a4a')
      const deep = toon('#d63f37')
      const belly = mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.006, 18), deep)
      belly.scale.z = 0.78
      belly.position.y = 0.012
      g.add(belly)
      const shell = mesh(new THREE.SphereGeometry(0.03, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), red)
      shell.scale.set(1, 0.62, 0.78)
      shell.position.y = 0.014
      g.add(shell)
      ;[-1, 1].forEach((side) => {
        for (let i = 0; i < 3; i++) {
          const x = -0.014 + i * 0.011
          const knee = [x - 0.004, 0.02, side * 0.034]
          rod(g, [x, 0.013, side * 0.02], knee, 0.0026, deep, { outline: false })
          rod(g, knee, [x - 0.009, 0.0015, side * 0.043], 0.0022, deep, { outline: false })
        }
        // Pincer: an arm up and forward, a fat claw, and a hinged tip that snaps
        const wrist = [0.04, 0.026, side * 0.026]
        rod(g, [0.022, 0.016, side * 0.016], wrist, 0.0036, red)
        const claw = mesh(new THREE.SphereGeometry(0.0095, 12, 8), red)
        claw.scale.set(1.35, 0.85, 0.8)
        claw.position.set(0.047, 0.027, side * 0.028)
        g.add(claw)
        const fixed = mesh(new THREE.ConeGeometry(0.0042, 0.014, 8), red)
        fixed.rotation.z = -Math.PI / 2
        fixed.position.set(0.06, 0.025, side * 0.028)
        g.add(fixed)
        const hinge = new THREE.Group()
        hinge.position.set(0.054, 0.031, side * 0.028)
        const tip = mesh(new THREE.ConeGeometry(0.0036, 0.013, 8), red)
        tip.rotation.z = -Math.PI / 2
        tip.position.x = 0.006
        hinge.add(tip)
        g.add(hinge)
        animators.push((t) => {
          const snap = Math.max(0, Math.sin(t * 2.4 + side)) ** 6
          hinge.rotation.z = 0.35 - snap * 0.35
        })
        // Eye on a stalk
        rod(g, [0.016, 0.026, side * 0.007], [0.02, 0.04, side * 0.009], 0.0016, deep, { outline: false })
        const eye = mesh(new THREE.SphereGeometry(0.0048, 10, 8), toon('#ffffff'))
        eye.position.set(0.02, 0.043, side * 0.009)
        g.add(eye)
        const pupil = mesh(new THREE.SphereGeometry(0.0026, 8, 6), toon('#2a2433'), { outline: false })
        pupil.position.set(0.0238, 0.0436, side * 0.009)
        g.add(pupil)
      })
      // Scuttles sideways around where it was placed
      const scuttle = new THREE.Group()
      scuttle.add(g)
      animators.push((t) => { g.position.z = Math.sin(t * 0.8) * 0.01 })
      return scuttle
    },
    starfish: (prop) => {
      // Five puffy arms that taper to round tips and curl up a little, a soft centre and a row
      // of pale bumps along each arm. Colour from the variant; takes nothing from `rng`.
      const g = new THREE.Group()
      const colors = [['#ff8a5c', '#ffd2bd'], ['#ff6f91', '#ffd0dc'], ['#ffb347', '#fff0c9']]
      const [body, bumpColor] = colors[prop.variant % colors.length]
      const skin = toon(body)
      const bump = toon(bumpColor)
      const arms = new THREE.Group()
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + Math.PI / 2
        const arm = new THREE.Group()
        arm.rotation.y = -angle
        const limb = mesh(new THREE.ConeGeometry(0.0105, 0.036, 10), skin)
        limb.rotation.z = -Math.PI / 2 + 0.12
        limb.scale.set(1, 1, 0.55)
        limb.position.set(0.02, 0.006, 0)
        arm.add(limb)
        const tip = mesh(new THREE.SphereGeometry(0.0032, 8, 6), skin, { outline: false })
        tip.position.set(0.037, 0.0085, 0)
        arm.add(tip)
        ;[0.012, 0.021, 0.029].forEach((x, j) => {
          const dot = mesh(new THREE.SphereGeometry(0.0019 - j * 0.0003, 6, 5), bump, { outline: false })
          dot.position.set(x, 0.0095 - j * 0.0007 + x * 0.06, 0)
          arm.add(dot)
        })
        arms.add(arm)
      }
      g.add(arms)
      const centre = mesh(new THREE.SphereGeometry(0.0125, 14, 10), skin)
      centre.scale.y = 0.55
      centre.position.y = 0.006
      g.add(centre)
      const middle = mesh(new THREE.SphereGeometry(0.0028, 8, 6), bump, { outline: false })
      middle.position.y = 0.0128
      g.add(middle)
      g.scale.setScalar(1.35)
      return g
    },
    rocks: () => {
      const g = new THREE.Group()
      const n = 2 + Math.floor(random().range(0, 2))
      for (let i = 0; i < n; i++) {
        const rock = mesh(new THREE.DodecahedronGeometry(0.026 + random().range(0, 0.02), 0), toon(i % 2 ? '#b9b3c9' : '#a29cb4', { flat: true }))
        rock.position.set(random().range(-0.035, 0.035), 0.01, random().range(-0.035, 0.035))
        rock.scale.y = 0.7
        rock.rotation.set(random().range(0, 3), random().range(0, 3), 0)
        g.add(rock)
      }
      return g
    },
    hut: () => {
      const g = new THREE.Group()
      const walls = mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.085, 10), toon('#e8c58f', { flat: true }))
      walls.position.y = 0.0425
      g.add(walls)
      const roof = mesh(new THREE.ConeGeometry(0.11, 0.095, 12), toon('#d9b25d', { flat: true }))
      roof.position.y = 0.132
      g.add(roof)
      const door = mesh(new THREE.BoxGeometry(0.026, 0.048, 0.01), toon('#7a5236'))
      door.position.set(0, 0.026, 0.066)
      g.add(door)
      return g
    },
    canoe: () => {
      const g = new THREE.Group()
      const hull = mesh(new THREE.SphereGeometry(0.05, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon(P.accent, { side: THREE.DoubleSide }))
      hull.scale.set(1.9, 0.5, 0.6)
      hull.position.y = 0.022
      g.add(hull)
      for (const x of [-0.039, 0.039]) {
        const seat = mesh(new THREE.BoxGeometry(0.017, 0.005, 0.054), toon('#cfa476'))
        seat.position.set(x, 0.021, 0)
        g.add(seat)
      }
      return g
    },
    mushrooms: () => {
      // Three toadstools of rising size, each leaning out a little, red caps dotted with cream
      const g = new THREE.Group()
      const shapes = mushroomShapes()
      for (let i = 0; i < 3; i++) {
        const s = (0.6 + i * 0.25) * 0.075
        const one = new THREE.Group()
        one.position.set((i - 1) * 0.026, 0, random().range(-0.018, 0.018))
        one.rotation.set(random().range(-0.15, 0.15), random().range(0, Math.PI * 2), (1 - i) * 0.16)
        one.scale.setScalar(s)
        g.add(one)
        one.add(mesh(shapes.stem, toon('#fff6e6')))
        const cap = mesh(shapes.cap, toon(i === 1 ? '#e5a84f' : '#e0524a'))
        cap.position.y = 0.37
        cap.scale.set(0.34, 0.34, 0.34)
        one.add(cap)
        if (i !== 1) {
          const seed = random().range(0, 1)
          const spots = mergeGeometries(Array.from({ length: 6 }, (_, k) => shapes.spot.clone().applyMatrix4(mushroomSpot(k, seed))))
          cap.add(mesh(spots, toon('#fff4dc'), { outline: false, cast: false }))
        }
      }
      return g
    },
    lantern: () => {
      const g = new THREE.Group()
      const post = mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.14, 6), toon('#4b3a3a'))
      post.position.y = 0.07
      g.add(post)
      const lamp = mesh(new THREE.BoxGeometry(0.024, 0.03, 0.024), glow(P.accent), { cast: false })
      lamp.position.y = 0.15
      g.add(lamp)
      const cap = mesh(new THREE.ConeGeometry(0.021, 0.016, 4), toon('#4b3a3a', { flat: true }))
      cap.position.y = 0.173
      cap.rotation.y = Math.PI / 4
      g.add(cap)
      if (night && pointLights.length < 3) pointLights.push({ object: lamp, color: P.accent })
      return g
    },
    pumpkin: () => {
      const g = new THREE.Group()
      const body = mesh(new THREE.SphereGeometry(0.03, 12, 8), toon('#f28c28', { flat: true }))
      body.scale.y = 0.75
      body.position.y = 0.022
      g.add(body)
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7
        const rib = mesh(new THREE.SphereGeometry(0.019, 8, 6), toon('#e78228'), { outline: false })
        rib.scale.set(0.73, 1.15, 0.73)
        rib.position.set(Math.cos(angle) * 0.019, 0.022, Math.sin(angle) * 0.019)
        g.add(rib)
      }
      const stem = mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.014, 5), toon('#5d8a3a'))
      stem.position.y = 0.05
      g.add(stem)
      return g
    },
    bench: () => {
      const g = new THREE.Group()
      const wood = toon('#c58a5a', { flat: true })
      const seat = mesh(new THREE.BoxGeometry(0.12, 0.007, 0.034), wood)
      seat.position.y = 0.03
      g.add(seat)
      const back = mesh(new THREE.BoxGeometry(0.12, 0.026, 0.005), wood)
      back.position.set(0, 0.052, -0.017)
      g.add(back)
      ;[-0.05, 0.05].forEach((x) => {
        const leg = mesh(new THREE.BoxGeometry(0.007, 0.03, 0.03), toon('#4b3a3a'))
        leg.position.set(x, 0.015, 0)
        g.add(leg)
      })
      return g
    },
    snowman: () => {
      const g = new THREE.Group()
      const snow = toon('#ffffff')
      ;[[0.038, 0.034], [0.028, 0.09], [0.02, 0.132]].forEach(([r, y]) => {
        const ball = mesh(new THREE.SphereGeometry(r, 14, 10), snow)
        ball.position.y = y
        g.add(ball)
      })
      const nose = mesh(new THREE.ConeGeometry(0.005, 0.022, 6), toon('#ff8c2b'))
      nose.rotation.x = Math.PI / 2
      nose.position.set(0, 0.132, 0.028)
      g.add(nose)
      ;[-1, 1].forEach((side) => {
        const eye = mesh(new THREE.SphereGeometry(0.0035, 6, 6), toon('#2b2b38'))
        eye.position.set(side * 0.008, 0.14, 0.018)
        g.add(eye)
      })
      const scarf = mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 16), toon(P.accent))
      scarf.rotation.x = Math.PI / 2
      scarf.position.y = 0.113
      g.add(scarf)
      return g
    },
    igloo: () => {
      const g = new THREE.Group()
      const ice = toon('#f4f9ff', { flat: true })
      g.add(mesh(new THREE.SphereGeometry(0.077, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), ice))
      const tunnel = mesh(new THREE.SphereGeometry(0.034, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), ice)
      tunnel.scale.z = 1.3
      tunnel.position.z = 0.064
      g.add(tunnel)
      const door = mesh(new THREE.CircleGeometry(0.019, 12, 0, Math.PI), toon('#3a4a66', { side: THREE.DoubleSide }), { cast: false })
      door.position.set(0, 0, 0.108)
      g.add(door)
      return g
    },
    present: () => {
      const g = new THREE.Group()
      const box = mesh(new THREE.BoxGeometry(0.043, 0.038, 0.043), toon(P.accent))
      box.position.y = 0.019
      g.add(box)
      ;[[0.045, 0.04, 0.009], [0.009, 0.04, 0.045]].forEach(([w, h, d]) => {
        const ribbon = mesh(new THREE.BoxGeometry(w, h, d), toon('#ffffff'))
        ribbon.position.y = 0.019
        g.add(ribbon)
      })
      return g
    },
    tent: () => {
      const g = new THREE.Group()
      const tent = mesh(new THREE.ConeGeometry(0.095, 0.13, 4), toon('#ffffff', { map: stripeTexture([P.accent, '#fff3e0'], 8), flat: true }))
      tent.rotation.y = Math.PI / 4
      tent.position.y = 0.065
      g.add(tent)
      // A triangle pointing up, leaned back to lie on the sloping front face
      const door = mesh(new THREE.CircleGeometry(0.026, 3), toon('#3d2f2a'), { cast: false })
      door.position.set(0, 0.024, 0.057)
      door.rotation.set(-0.48, 0, Math.PI / 2)
      g.add(door)
      return g
    },
    jar: () => {
      const points = [[0, 0], [0.021, 0], [0.03, 0.021], [0.026, 0.043], [0.014, 0.053], [0.016, 0.062]].map(([x, y]) => new THREE.Vector2(x, y))
      const g = new THREE.Group()
      g.add(mesh(new THREE.LatheGeometry(points, 12), toon('#d98a5a', { side: THREE.DoubleSide })))
      const lip = mesh(new THREE.TorusGeometry(0.016, 0.0025, 6, 14), toon('#efb37f'))
      lip.rotation.x = Math.PI / 2
      lip.position.y = 0.062
      g.add(lip)
      return g
    },
    cupcake: () => {
      const g = new THREE.Group()
      const wrapper = mesh(new THREE.CylinderGeometry(0.038, 0.029, 0.043, 14), toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 12) }))
      wrapper.position.y = 0.0215
      g.add(wrapper)
      const frosting = mesh(new THREE.SphereGeometry(0.043, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon('#fff0f6'))
      frosting.position.y = 0.043
      g.add(frosting)
      const cherry = mesh(new THREE.SphereGeometry(0.011, 10, 8), toon('#ff3b5c'))
      cherry.position.y = 0.09
      g.add(cherry)
      return g
    },
    candyCane: () => {
      const path = new THREE.CurvePath()
      path.add(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.13, 0)))
      path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0, 0.175, 0), new THREE.Vector3(0.03, 0.165, 0)))
      const texture = stripeTexture(['#ff4d6d', '#ffffff'], 2)
      texture.repeat.set(10, 1)
      const g = new THREE.Group()
      g.add(mesh(new THREE.TubeGeometry(path, 32, 0.01, 8), toon('#ffffff', { map: texture })))
      return g
    },
    gumdrops: () => {
      const g = new THREE.Group()
      ;['#7ad9ff', '#ffd23f', '#9cf27a'].forEach((color, i) => {
        const drop = mesh(new THREE.SphereGeometry(0.019, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(color))
        drop.scale.y = 1.3
        drop.position.set((i - 1) * 0.034, 0, random().range(-0.017, 0.017))
        g.add(drop)
      })
      return g
    },
    campfire: () => {
      const g = new THREE.Group()
      for (let i = 0; i < 7; i++) {
        const stone = mesh(new THREE.DodecahedronGeometry(0.01, 0), toon('#8d8aa0', { flat: true }))
        const a = (i / 7) * Math.PI * 2
        stone.position.set(Math.cos(a) * 0.034, 0.007, Math.sin(a) * 0.034)
        g.add(stone)
      }
      ;[0.4, -0.4].forEach((rot) => {
        const log = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), toon('#7a5236'))
        log.rotation.set(Math.PI / 2, 0, rot)
        log.position.y = 0.007
        g.add(log)
      })
      const outer = mesh(new THREE.ConeGeometry(0.019, 0.05, 7), glow('#ff9a3c'), { cast: false })
      outer.position.y = 0.03
      g.add(outer)
      const inner = mesh(new THREE.ConeGeometry(0.01, 0.034, 7), glow('#ffe36b'), { cast: false })
      inner.position.y = 0.024
      g.add(inner)
      animators.push((t) => {
        outer.scale.y = 1 + Math.sin(t * 11) * 0.12 + Math.sin(t * 7.3) * 0.08
        inner.scale.y = 1 + Math.sin(t * 13 + 1) * 0.15
      })
      pointLights.unshift({ object: outer, color: '#ffa860', strength: 1.4 })
      return g
    },
    chest: () => {
      const g = new THREE.Group()
      const wood = toon('#9a6337', { flat: true })
      const gold = toon('#ffd34d', { emissive: '#6b4a00' })
      const body = mesh(new THREE.BoxGeometry(0.077, 0.043, 0.052), wood)
      body.position.y = 0.0215
      g.add(body)
      const lid = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.077, 10, 1, false, 0, Math.PI), wood)
      lid.rotation.z = Math.PI / 2
      lid.position.y = 0.043
      g.add(lid)
      const band = mesh(new THREE.BoxGeometry(0.01, 0.045, 0.054), gold)
      band.position.y = 0.0225
      g.add(band)
      for (let i = 0; i < 6; i++) {
        const coin = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.003, 10), gold)
        coin.position.set(random().range(-0.017, 0.07), 0.002 + i * 0.001, random().range(0.026, 0.06))
        coin.rotation.x = random().range(-0.2, 0.2)
        g.add(coin)
      }
      return g
    },
    lighthouse: () => {
      const g = new THREE.Group()
      const tower = mesh(new THREE.CylinderGeometry(0.03, 0.047, 0.26, 14), toon('#ffffff', { map: stripeTexture(['#ff5b6b', '#ffffff'], 6, true) }))
      tower.position.y = 0.13
      g.add(tower)
      const deck = mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.01, 14), toon('#3d3d55'))
      deck.position.y = 0.265
      g.add(deck)
      const lamp = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.034, 10), glow('#fff2a8'), { cast: false })
      lamp.position.y = 0.287
      g.add(lamp)
      const roof = mesh(new THREE.ConeGeometry(0.034, 0.04, 14), toon('#ff5b6b'))
      roof.position.y = 0.324
      g.add(roof)
      if (night) pointLights.unshift({ object: lamp, color: '#fff2a8', strength: 1.2 })
      return g
    },
    // --- Decor only (HupGlobeDecor) ---
    beachWoman: (prop) => sunbatherFigure(prop, false, true),
    beachMan: (prop) => sunbatherFigure(prop, true, true),
    sunbather: (prop) => sunbatherFigure(prop, false),
    sunbatherBoy: (prop) => sunbatherFigure(prop, true),
    upLogo: (prop) => plantedMark(prop, upMarkShapes(), 0.0023, '#8296f2', true),
    luksoLogo: (prop) => plantedMark(prop, luksoMarkShapes(), 0.0045, '#fe005b', false),
    flamingo: () => {
      const g = new THREE.Group()
      const pink = toon('#ff8fb1')
      const dark = toon('#f2668f', { flat: true })
      const leg = mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.075, 5), dark)
      leg.position.y = 0.0375
      g.add(leg)
      const tucked = mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.034, 5), dark)
      tucked.position.set(0.008, 0.064, 0.006)
      tucked.rotation.z = 1.1
      g.add(tucked)
      const body = mesh(new THREE.SphereGeometry(0.026, 12, 10), pink)
      body.scale.set(1.35, 0.85, 0.9)
      body.position.y = 0.088
      g.add(body)
      const tail = mesh(new THREE.ConeGeometry(0.011, 0.026, 8), dark)
      tail.rotation.z = Math.PI / 2 + 0.4
      tail.position.set(-0.038, 0.095, 0)
      g.add(tail)
      const neckCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.026, 0.096, 0), new THREE.Vector3(0.04, 0.128, 0),
        new THREE.Vector3(0.02, 0.152, 0), new THREE.Vector3(0.033, 0.178, 0),
      ])
      g.add(mesh(new THREE.TubeGeometry(neckCurve, 14, 0.0052, 6), pink))
      const head = mesh(new THREE.SphereGeometry(0.0105, 10, 8), pink)
      head.position.set(0.035, 0.182, 0)
      g.add(head)
      const beak = mesh(new THREE.ConeGeometry(0.0052, 0.017, 6), toon('#2f2a33'))
      beak.rotation.z = -Math.PI / 2 - 0.6
      beak.position.set(0.047, 0.176, 0)
      g.add(beak)
      return g
    },
    gnome: (prop) => {
      const g = new THREE.Group()
      const hats = ['#e2403f', '#4f8cff', '#3fae66']
      const body = mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.034, 10), toon('#5b7bd6'))
      body.position.y = 0.017
      g.add(body)
      const beard = mesh(new THREE.ConeGeometry(0.014, 0.026, 10), toon('#ffffff'))
      beard.rotation.x = Math.PI
      beard.position.set(0, 0.036, 0.006)
      g.add(beard)
      const face = mesh(new THREE.SphereGeometry(0.011, 10, 8), toon('#ffd2b0'))
      face.position.y = 0.05
      g.add(face)
      const nose = mesh(new THREE.SphereGeometry(0.004, 6, 6), toon('#ff9f8a'))
      nose.position.set(0, 0.049, 0.011)
      g.add(nose)
      const hat = mesh(new THREE.ConeGeometry(0.013, 0.04, 10), toon(hats[prop.variant % hats.length]))
      hat.position.y = 0.078
      hat.rotation.z = 0.12
      g.add(hat)
      return g
    },
    balloon: (prop) => {
      const g = new THREE.Group()
      const ride = new THREE.Group()
      ride.position.y = 0.34
      const stripes = [[P.accent, '#ffffff'], ['#ff6b6b', '#ffe66d'], ['#6ec3ff', '#ffffff']][prop.variant % 3]
      const envelope = mesh(new THREE.SphereGeometry(0.055, 16, 12), toon('#ffffff', { map: stripeTexture(stripes, 8) }))
      envelope.scale.y = 1.15
      envelope.position.y = 0.07
      ride.add(envelope)
      const throat = mesh(new THREE.ConeGeometry(0.03, 0.03, 12), toon(stripes[0]))
      throat.rotation.x = Math.PI
      throat.position.y = 0.012
      ride.add(throat)
      ;[[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sz]) => {
        const rope = mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.036, 4), toon('#6b5040'), { outline: false })
        rope.position.set(sx * 0.009, -0.016, sz * 0.009)
        ride.add(rope)
      })
      const basket = mesh(new THREE.BoxGeometry(0.024, 0.018, 0.024), toon('#b98a5a', { flat: true }))
      basket.position.y = -0.04
      ride.add(basket)
      g.add(ride)
      const phase = prop.rotation
      animators.push((t) => {
        ride.position.y = 0.34 + Math.sin(t * 0.9 + phase) * 0.012
        ride.rotation.y = t * 0.15 + phase
      })
      return g
    },
  }
  return builders
}
