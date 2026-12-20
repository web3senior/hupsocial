import * as THREE from 'three'
import { COVE_PATCH, SEA_SURFACE, heightAt } from './terrain'

export const MAIN_TILE = { x: 0, z: 0, size: 380, segments: 300 }
export const COVE_TILE = { ...COVE_PATCH, segments: 64 }

/** Store signed depth at the exact vertices drawn by the beach. Dry vertices
 * must stay negative so zero falls where each triangle meets the water. */
export function shorelineTile({ x, z, size, segments }) {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(x, 0, z)
  const position = geometry.attributes.position
  const depths = new Float32Array(position.count)
  for (let i = 0; i < position.count; i++) {
    position.setY(i, heightAt(position.getX(i), position.getZ(i)))
    depths[i] = SEA_SURFACE - position.getY(i)
  }
  geometry.computeVertexNormals()
  const depth = new THREE.DataTexture(depths, segments + 1, segments + 1, THREE.RedFormat, THREE.FloatType)
  depth.needsUpdate = true
  return { geometry, depth }
}

// PlaneGeometry splits each cell from bottom left to top right. Interpolate
// the same three vertices on either side of that diagonal, even on steep banks.
export const SHORE_DEPTH_GLSL = /* glsl */ `
  float shoreDepth(highp sampler2D depths, vec2 uv) {
    ivec2 cells = textureSize(depths, 0) - 1;
    vec2 grid = uv * vec2(cells);
    ivec2 corner = min(ivec2(grid), cells - 1);
    vec2 f = grid - vec2(corner);
    int stepDir = 1;
    if (f.x + f.y > 1.0) {
      corner += ivec2(1);
      f = 1.0 - f;
      stepDir = -1;
    }
    float a = texelFetch(depths, corner, 0).r;
    float b = texelFetch(depths, corner + ivec2(stepDir, 0), 0).r;
    float c = texelFetch(depths, corner + ivec2(0, stepDir), 0).r;
    return a + (b - a) * f.x + (c - a) * f.y;
  }
`
