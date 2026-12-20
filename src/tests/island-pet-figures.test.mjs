// Run with node --import ./src/tests/achievements/loader.mjs --test src/tests/island-pet-figures.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { PET_BREEDS } from '@/config/islandPets'
import { petParts } from '@/components/island/petFigure'
import { frameShopCamera, PET_PREVIEW_CAMERA, PET_PREVIEW_DURATION, petPreviewFrame, posePet, poseShopPet } from '@/components/island/petPose'

function rigFor(parts) {
  const { dims, eyeY, mouth } = parts
  const turn = new Group()
  const { center, depth, scale } = petPreviewFrame(dims)
  turn.scale.setScalar(scale)
  turn.position.z = depth
  const attach = (parent, at) => {
    const group = new Group()
    group.position.fromArray(at)
    parent.add(group)
    return group
  }
  const hips = attach(turn, [0, dims.hipsY, -center])
  const head = attach(hips, dims.neck)
  const eyes = attach(head, [0, eyeY, 0])
  const tail = attach(hips, dims.tailRoot)
  const legs = dims.legRoots.map(({ at }) => attach(hips, at))
  const carry = attach(head, mouth)
  return { turn, hips, head, eyes, tail, legs, carry }
}

test('every shop pet shares its painted meshes and has grounded feet or flippers', () => {
  for (const breed of PET_BREEDS) {
    const parts = petParts(breed)
    const { dims } = parts
    assert.equal(petParts(breed), parts)
    assert.equal(dims.legRoots.length, breed.look.kind === 'seal' ? 2 : 4)
    for (const key of ['body', 'head', 'eyes', 'leg', 'tail', 'ball']) {
      const { body, hull } = parts[key]
      for (const mesh of [body, hull].filter(Boolean)) {
        const { position, color, normal } = mesh.attributes
        assert.equal(color.count, position.count)
        assert.equal(normal.count, position.count)
        assert.ok(mesh.index.count > 0)
        for (const attribute of [position, normal, color]) {
          assert.ok(attribute.array.every(Number.isFinite), breed.id + ' ' + key)
        }
      }
    }
    parts.leg.body.computeBoundingBox()
    for (const { at } of dims.legRoots) {
      const floor = dims.hipsY + at[1] + parts.leg.body.boundingBox.min.y
      assert.ok(Math.abs(floor) < 0.02, breed.id + ' ground offset ' + floor)
    }
  }
})

test('eye closure and carrying a ball are independent for two pets of the same breed', () => {
  for (const breed of PET_BREEDS) {
    const parts = petParts(breed)
    const a = rigFor(parts)
    const b = rigFor(parts)
    const pose = { time: 0, speed: 0, delta: 5, lookYaw: 0, joy: 0.5 }
    posePet(a, parts.dims, { ...pose, s: {}, act: 'sleep' })
    posePet(b, parts.dims, { ...pose, s: {}, act: 'stand', carrying: true })
    assert.ok(a.eyes.scale.y < 0.1)
    assert.equal(b.eyes.scale.y, 1)
    assert.equal(a.carry.visible, false)
    assert.equal(b.carry.visible, true)
    assert.deepEqual(b.carry.position.toArray(), parts.mouth)
  }
})

test('a paused shop has a complete initial pose and does not advance until resumed', () => {
  const parts = petParts(PET_BREEDS[0])
  const rig = rigFor(parts)
  const state = {}
  const frame = (playing) => poseShopPet(rig, parts.dims, rig.turn, state, 1 / 30, playing)
  frame(false)
  assert.ok(rig.turn.rotation.y > 0 && rig.head.rotation.y < 0)
  assert.equal(state.time, 0)
  frame(true)
  const yaw = rig.turn.rotation.y
  const time = state.time
  assert.ok(time > 0)
  frame(false)
  assert.equal(rig.turn.rotation.y, yaw)
  assert.equal(state.time, time)
  frame(true)
  assert.ok(state.time > time)
})

test('all shop tricks stay in the preview frame', () => {
  const camera = new PerspectiveCamera(PET_PREVIEW_CAMERA.fov, 1.54, 0.1, 100)
  camera.position.fromArray(PET_PREVIEW_CAMERA.position)
  camera.lookAt(0, 0.47, 0)
  camera.updateMatrixWorld()
  const view = new Matrix4()
  const transform = new Matrix4()
  const point = new Vector3()
  for (const breed of PET_BREEDS) {
    const parts = petParts(breed)
    const rig = rigFor(parts)
    const state = {}
    const meshes = [[rig.hips, parts.body], [rig.head, parts.head], [rig.eyes, parts.eyes], [rig.tail, parts.tail], ...rig.legs.map(leg => [leg, parts.leg])]
    let extent = 0
    // Sample one full loop at 20 fps, projecting the actual mesh vertices.
    for (let frame = 0; frame <= PET_PREVIEW_DURATION * 20; frame++) {
      poseShopPet(rig, parts.dims, rig.turn, state, 0.05, true)
      frameShopCamera(camera, parts.dims, rig.turn.scale.x, state)
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      rig.turn.updateMatrixWorld()
      for (const [group, part] of meshes) {
        transform.multiplyMatrices(view, group.matrixWorld)
        const positions = part.body.attributes.position
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(transform)
          extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y))
        }
      }
    }
    assert.ok(extent < 1, breed.id + ' reaches ' + extent + ' of the frame')
  }
})
