import * as THREE from 'three'
import { CAVE, FALLS, PATHS, PATH_WIDTH, VOLCANO, heightAt, islandProps, onTrail, volcanoRadius } from './terrain'

// Only the main island needs the path and contact shade texture.
const SPAN = 160
const SIZE = 1024

// Keep trunks off the bare cone without disturbing the game's seeded layout.
export const onGreenSlope = ({ x, z }) => volcanoRadius(x, z) > 0.64

/** Scatter in pockets, leaving the trails, stream and open ground clear for travel and digging. */
export function groundCover(trees) {
  const shrubs = []
  const flowers = []
  const tufts = []
  const stones = []
  const pocket = (x, z, seed, woody) => {
    const turn = seed * 2.4
    for (let i = 0; i < 13; i++) {
      const angle = turn + i * 2.4
      const spread = Math.sqrt(i) * 0.59
      const px = x + Math.cos(angle) * spread
      const pz = z + Math.sin(angle) * spread
      const y = heightAt(px, pz)
      if (y < 1.15 || y > 13 || onTrail(px, pz, 0.28)) continue
      const scale = 0.8 + 0.35 * Math.sin(seed * 3.74 + i * 1.36)
      const point = { x: px, z: pz, y, turn: angle }
      if (woody && i < 4) shrubs.push({ ...point, size: (1.2 - i * 0.16) * scale })
      else if (i === 4) stones.push({ ...point, size: scale * (woody ? 0.67 : 0.33) })
      else if (i % 3 === 0 || (!woody && i < 4)) flowers.push({ ...point, size: scale + 0.28 })
      else tufts.push({ ...point, size: scale * 1.24 })
    }
  }
  trees.forEach(({ x, turn, z }, i) => {
    pocket(x + Math.sin(turn) * 1.5, z + Math.cos(turn) * 1.5, i, i % 3 !== 2)
  })
  for (const path of PATHS) {
    for (let i = 3; i < path.length; i += 5) {
      const a = path[i - 1]
      const b = path[i]
      const side = i % 2 ? 1 : -1
      const offset = side * (PATH_WIDTH / 2 + 1.65) / Math.hypot(b.x - a.x, b.z - a.z)
      pocket(b.x - (b.z - a.z) * offset, b.z + (b.x - a.x) * offset, i, i % 4 === 0)
    }
  }
  return { shrubs, flowers, tufts, stones }
}

// A dig period can move the Xs after the scenery was built. Thin only the new
// meadow details, leaving the planted trees, seeded dig sites and holes intact.
export function clearDigSites(cover, sites) {
  if (!sites.length) return cover
  const clear = ({ x, z, size }) => sites.every((site) => (x - site.x) ** 2 + (z - site.z) ** 2 > (1.15 + size) ** 2)
  return {
    shrubs: cover.shrubs.filter(clear),
    flowers: cover.flowers.filter(clear),
    tufts: cover.tufts.filter(clear),
    stones: cover.stones.filter(clear),
  }
}

/** Red stores contact shade, green stores the trails. Both follow the terrain in world space. */
export function surfaceTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  ctx.translate(SIZE / 2, SIZE / 2)
  ctx.scale(SIZE / SPAN, SIZE / SPAN)
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(-SPAN / 2, -SPAN / 2, SPAN, SPAN)
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  shade.addColorStop(0, 'rgba(0,0,0,0.68)')
  shade.addColorStop(0.38, 'rgba(0,0,0,0.3)')
  shade.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = shade
  const shadow = ({ x, z, size = 1 }, radius) => {
    ctx.save()
    ctx.translate(x, z)
    ctx.scale(radius * size, radius * size)
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  const props = islandProps()
  for (const tree of props.trees) if (onGreenSlope(tree)) shadow(tree, 3.8)
  for (const palm of props.palms) shadow(palm, 2.4)
  for (const hut of props.huts) shadow(hut, 4)
  for (const rock of props.rocks) shadow(rock, 1.65)
  for (const patch of props.mushrooms) shadow(patch, 1.3)
  shadow(CAVE, 5.2)
  shadow(FALLS, 6 * FALLS.scale)

  // Rasterising all the curves in one stroke keeps junctions seamless, even when
  // the trail bends more tightly than the triangles of the ground underneath.
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.beginPath()
  for (const path of PATHS) {
    ctx.moveTo(path[0].x, path[0].z)
    for (const point of path) ctx.lineTo(point.x, point.z)
  }
  for (const [extra, green] of [[0.75, 38], [0.26, 56], [0, 110], [-0.38, 51]]) {
    ctx.lineWidth = PATH_WIDTH + extra
    ctx.strokeStyle = `rgb(0,${green},0)`
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.flipY = false
  return texture
}

export const HILLSIDE = /* glsl */ `
  {
    vec2 p = vLandWorld.xz;
    vec2 uv = p / ${SPAN.toFixed(1)} + 0.5;
    if (vLandWorld.y > 0.0 && all(lessThan(abs(uv - 0.5), vec2(0.5))) && vIsle.x < 0.001) {
      vec2 paint = texture2D(uSurface, uv).rg;
      float radius = vIsle.z;
      float patches = valueNoise(p * 0.16) * 0.7 + valueNoise(p * 0.63) * 0.3;
      float fleck = valueNoise(p * 2.9);
      float green = smoothstep(0.01, 0.07, diffuseColor.g - diffuseColor.r);
      vec3 meadow = mix(vec3(0.64, 0.8, 0.44), vec3(1.82, 1.26, 0.5), smoothstep(0.14, 0.88, patches));
      diffuseColor.rgb *= mix(vec3(1.0), meadow, green);

      // Fluted basalt in warm light, with moss reaching up between the ribs.
      if (radius < 0.78) {
        vec2 axis = p - vec2(${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)});
        float angle = atan(axis.y, axis.x + 0.0001);
        float twist = angle + (patches - 0.5) * 0.09;
        float ridge = sin(twist * 11.0 + 1.6 * radius) + 0.52 * sin(twist * 23.0 - 4.0 * radius);
        float edge = radius + 0.058 * ridge + (patches - 0.5) * 0.13;
        float rock = 1.0 - smoothstep(0.49, 0.54, edge);
        float plane = smoothstep(-0.88, 0.82, ridge + (patches - 0.5) * 0.65);
        plane = mix(plane, floor(plane * 5.0) / 5.0, 0.45);
        vec3 basalt = mix(vec3(0.16, 0.055, 0.036), vec3(0.59, 0.24, 0.105), plane);
        basalt *= mix(0.52, 1.0, smoothstep(0.18, 0.28, radius));
        diffuseColor.rgb = mix(diffuseColor.rgb, basalt, rock);
        // Narrow molten seams start inside the lip and taper at different heights.
        float run = 0.36 + 0.13 * (0.5 + 0.5 * sin(angle * 3.0));
        float crack = abs(fract(angle * 1.27324 + 0.34 + 0.19 * sin(radius * 15.0 + angle * 4.0) + fleck * 0.025) - 0.5);
        float seam = (1.0 - smoothstep(0.008, 0.052, crack)) * (1.0 - smoothstep(0.29, run, radius));
        float rim = 1.0 - smoothstep(0.235, 0.3, radius);
        float heat = 1.0 - smoothstep(0.14, 0.253, radius);
        totalEmissiveRadiance += vec3(1.0, 0.19, 0.018) * (heat + 0.32 * rim + 1.62 * seam);
      }

      float trail = smoothstep(0.1, 0.83, paint.g + (fleck - 0.5) * 0.21);
      vec3 sand = mix(vec3(0.62, 0.31, 0.108), vec3(0.99, 0.65, 0.28), paint.g);
      sand *= 0.78 + patches * 0.28 + fleck * 0.11;
      // The switchbacks turn to darker worn stone as they climb the bare cone.
      float slope = 1.0 - smoothstep(0.55, 0.92, radius);
      trail *= 1.0 - smoothstep(0.0, 0.8, slope) * (1.0 - smoothstep(0.79, 1.0, paint.g));
      diffuseColor.rgb = mix(diffuseColor.rgb, sand, trail * (1.0 - 0.96 * slope));
      diffuseColor.rgb *= paint.r;
    }
  }
`
