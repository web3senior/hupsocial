import * as THREE from 'three'

export function makePalmFrond() {
  const frond = new THREE.SphereGeometry(1, 10, 20).rotateX(Math.PI / 2)
  const vertices = frond.attributes.position
  const colors = new Float32Array(vertices.count * 3)
  const base = new THREE.Color('#387538')
  const light = new THREE.Color('#bfdf55')
  const paint = new THREE.Color()
  for (let i = 0; i < vertices.count; i++) {
    const along = (vertices.getZ(i) + 1) / 2
    const row = Math.floor(i / 11)
    const split = row > 4 && row < 17 && row % 3 === 0
    const width = Math.sin(Math.PI * along) * (0.78 - 0.27 * along) * (split ? 0.64 : 1)
    const arch = Math.sin(Math.PI * along) * 0.88 - along * along * 0.94
    const x = vertices.getX(i) * width
    const tint = 0.25 + 0.65 * Math.sin(Math.PI * along) + vertices.getY(i) * 0.1 - Math.abs(x) * 0.47
    paint.copy(base).lerp(light, tint).toArray(colors, i * 3)
    vertices.setXYZ(i, x, arch + vertices.getY(i) * 0.09 - Math.abs(x) * 0.46, along * 2.98 + Math.abs(x) * 0.44)
  }
  frond.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  frond.computeVertexNormals()
  return frond
}
