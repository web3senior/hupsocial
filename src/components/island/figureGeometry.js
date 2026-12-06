/**
 * @file components/island/figureGeometry.js
 * @description Geometry shared by the island's people: the beach-goers (propBuilders) and the
 * players' own figures (islanderFigure). Pure three.js.
 */

import * as THREE from 'three'

/**
 * A patch of an ellipsoid's surface, for clothes and swimwear that hug the body: the faces of a
 * sphere stretched to `radii` that pass `keep(x, y, z)` (in the ellipsoid's own frame). A `keep`
 * that answers true or false is asked about each face's centre, so the patch's edge follows the
 * faces; one that answers a number (at least 0 inside, below 0 outside, as a distance) cuts the
 * faces it crosses where it reaches 0, for a clean hem whatever the resolution.
 * Normals are the ellipsoid's own, so the patch shades as smoothly as the body under it. `uv` keeps
 * the sphere's texture coordinates, for a printed fabric.
 */
export function surfacePatch(radii, keep, widthSegments = 180, heightSegments = 120, { uv = false } = {}) {
  const sphere = new THREE.SphereGeometry(1, widthSegments, heightSegments).toNonIndexed()
  sphere.scale(...radii)
  const pos = sphere.attributes.position
  const points = []
  const normals = []
  const uvs = []
  const texture = sphere.attributes.uv
  const signed = typeof keep(0, 0, 0) === 'number'
  const corner = (k) => ({ x: pos.getX(k), y: pos.getY(k), z: pos.getZ(k), u: texture.getX(k), v: texture.getY(k) })
  const put = ({ x, y, z, u, v }) => {
    points.push(x, y, z)
    const n = new THREE.Vector3(x / radii[0] ** 2, y / radii[1] ** 2, z / radii[2] ** 2).normalize()
    normals.push(n.x, n.y, n.z)
    if (uv) uvs.push(u, v)
  }
  for (let i = 0; i < pos.count; i += 3) {
    const corners = [corner(i), corner(i + 1), corner(i + 2)]
    if (!signed) {
      const cx = (corners[0].x + corners[1].x + corners[2].x) / 3
      const cy = (corners[0].y + corners[1].y + corners[2].y) / 3
      const cz = (corners[0].z + corners[1].z + corners[2].z) / 3
      if (keep(cx, cy, cz)) corners.forEach(put)
      continue
    }
    const d = corners.map(({ x, y, z }) => keep(x, y, z))
    if (d.every((value) => value < 0)) continue
    if (d.every((value) => value >= 0)) {
      corners.forEach(put)
      continue
    }
    // Where the edge crosses the face: the part inside, in the face's own winding, as a fan
    const inside = []
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3
      if (d[a] >= 0) inside.push(corners[a])
      if (d[a] >= 0 !== d[b] >= 0) {
        const t = d[a] / (d[a] - d[b])
        const from = corners[a]
        const to = corners[b]
        inside.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t, u: from.u + (to.u - from.u) * t, v: from.v + (to.v - from.v) * t })
      }
    }
    for (let k = 1; k < inside.length - 1; k++) [inside[0], inside[k], inside[k + 1]].forEach(put)
  }
  sphere.dispose()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  return geometry
}
