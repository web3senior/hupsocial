/**
 * @file components/island/modelPieces.js
 * @description Building small toon models out of plain shapes, for the farm (Farmstead) and
 * people's dogs (petFigure). Each shape is placed, sized, turned and painted in vertex colours.
 * A model merges them into one mesh, with an ink hull made from its larger shapes, so a whole
 * creature draws in a couple of calls. Pure three.js.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const SHAPES = {
  // Low-poly details repeated across the beach and in the plot editor.
  bud: new THREE.SphereGeometry(1, 6, 4),
  bead: new THREE.SphereGeometry(1, 10, 7),
  cord: new THREE.CylinderGeometry(1, 1, 1, 5),
  band: new THREE.TorusGeometry(1, 0.13, 5, 12).rotateX(Math.PI / 2),
  ball: new THREE.SphereGeometry(1, 16, 12),
  cone: new THREE.ConeGeometry(1, 1, 10),
  rod: new THREE.CylinderGeometry(1, 1, 1, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  pyramid: new THREE.ConeGeometry(1, 1, 4),
  // A ring lying flat (round the y axis), its tube a fifth of its radius
  ring: new THREE.TorusGeometry(1, 0.2, 8, 24).rotateX(Math.PI / 2),
}

export const UP = new THREE.Vector3(0, 1, 0)

/**
 * One shape placed, sized and turned, painted into vertex colours. `rotation` is Euler angles
 * or a quaternion.
 */
export function piece(shape, color, position = [0, 0, 0], scale = 1, rotation = [0, 0, 0]) {
  const geometry = SHAPES[shape].clone()
  const size = Array.isArray(scale) ? scale : [scale, scale, scale]
  const turn = rotation.isQuaternion ? rotation : new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
  geometry.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), turn, new THREE.Vector3(...size)))
  const paint = new THREE.Color(color)
  const colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

/** A stretched ball from `a` to `b`, for limbs. */
export function limb(color, a, b, radius) {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const direction = to.clone().sub(from)
  const length = direction.length()
  return piece('ball', color, from.add(to).multiplyScalar(0.5).toArray(), [radius, length / 2 + radius * 0.4, radius], new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()))
}

/** Merges pieces into one painted mesh; the `inked` ones also make its outline hull. */
export function model(inked, plain = []) {
  return { body: mergeGeometries([...inked, ...plain]), hull: inked.length ? mergeGeometries(inked) : null }
}

export const disposeModel = (built) => {
  built.body.dispose()
  built.hull?.dispose()
}
