/**
 * @file components/island/figureGeometry.js
 * @description Geometry shared by the island's people: the beach-goers (propBuilders) and the
 * players' own figures (islanderFigure). Pure three.js.
 */

import * as THREE from 'three'

/**
 * A patch of an ellipsoid's surface, for clothes and swimwear that hug the body: the faces of a
 * sphere stretched to `radii` whose centres pass `keep(x, y, z)` (in the ellipsoid's own frame).
 * Normals are the ellipsoid's own, so the patch shades as smoothly as the body under it.
 */
export function surfacePatch(radii, keep, widthSegments = 180, heightSegments = 120) {
  const sphere = new THREE.SphereGeometry(1, widthSegments, heightSegments).toNonIndexed()
  sphere.scale(...radii)
  const pos = sphere.attributes.position
  const points = []
  const normals = []
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3
    if (!keep(cx, cy, cz)) continue
    for (let k = i; k < i + 3; k++) {
      const x = pos.getX(k)
      const y = pos.getY(k)
      const z = pos.getZ(k)
      points.push(x, y, z)
      const n = new THREE.Vector3(x / radii[0] ** 2, y / radii[1] ** 2, z / radii[2] ** 2).normalize()
      normals.push(n.x, n.y, n.z)
    }
  }
  sphere.dispose()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geometry
}
