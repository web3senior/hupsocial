import * as THREE from 'three'

export function makePalmFrond() {
  const frond = new THREE.SphereGeometry(1, 10, 14).rotateX(Math.PI / 2)
  const vertices = frond.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const along = (vertices.getZ(i) + 1) / 2
    const width = Math.sin(Math.PI * along) * (0.64 - 0.24 * along)
    const arch = Math.sin(Math.PI * along) * 0.75 - along * along * 0.72
    const x = vertices.getX(i) * width
    vertices.setXYZ(i, x, arch + vertices.getY(i) * 0.075 - Math.abs(x) * 0.28, along * 2.85)
  }
  frond.computeVertexNormals()
  return frond
}
