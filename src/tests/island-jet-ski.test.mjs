import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { DOCK, JET_DOCK, JET_SKI, ROWBOAT, advanceVessel, boardAt, boatFits, dockStateAt, landingNear } from '@/components/island/boatWorld'
import { buildIslander, islanderLook } from '@/components/island/islanderFigure'
import { JET_SEAT, poseIslander } from '@/components/island/islanderMotion'
import { jetSkiModel } from '@/components/island/jetSkiModel'

const launch = () => ({ ...JET_DOCK, boat: { vessel: JET_SKI, speed: 0 } })

test('each vessel has a reachable berth with enough room to launch', () => {
  for (const [vessel, dock, prompt] of [[JET_SKI, JET_DOCK, 'jetdock'], [ROWBOAT, DOCK, 'dock']]) {
    const { x, z, facing } = boardAt(vessel)
    assert.deepEqual({ x, z, facing }, dock)
    assert.ok(boatFits(x, z, facing))
    const land = landingNear(x, z)
    assert.ok(land)
    assert.equal(dockStateAt(land.x, land.z), prompt)
  }
})

test('a jet ski accelerates, boosts and brakes before reversing', () => {
  const p = launch()
  for (let i = 0; i < 60; i++) advanceVessel(p, 1, 0, false, 1, 1 / 60)
  assert.ok(p.boat.speed > 6 && p.boat.speed < 7.1)
  for (let i = 0; i < 60; i++) advanceVessel(p, 1, 0, true, 1, 1 / 60)
  assert.ok(p.boat.speed > 10 && p.boat.speed < 11.3)
  for (let i = 0; i < 10; i++) advanceVessel(p, -1, 0, true, 1, 1 / 60)
  assert.ok(p.boat.speed > 0 && p.boat.speed < 3)
  for (let i = 0; i < 50; i++) advanceVessel(p, -1, 0, true, 1, 1 / 60)
  assert.ok(p.boat.speed < -1 && p.boat.speed >= -2.35)
})

test('the same turn at 30 and 60 fps follows the same path', () => {
  const turn = (fps) => {
    const p = launch()
    for (let i = 0; i < fps; i++) advanceVessel(p, 1, 1, false, 1, 1 / fps)
    assert.ok(p.facing < JET_DOCK.facing - 1)
    return p
  }
  assert.deepEqual(turn(30), turn(60))
})

test('a boosted jet ski with a speed mushroom cannot cross the pier', () => {
  const p = launch()
  p.facing += Math.PI / 2
  p.boat.speed = 11.3 * 1.9
  for (let i = 0; i < 20; i++) {
    advanceVessel(p, 1, 0, true, 1.9, 0.05)
    assert.ok(boatFits(p.x, p.z, p.facing))
  }
  assert.ok(Math.hypot(p.x - JET_DOCK.x, p.z - JET_DOCK.z) < 0.3)
})

test('the painted hull and outline have finite geometry', () => {
  for (const mesh of [jetSkiModel.body, jetSkiModel.hull]) {
    assert.ok(mesh.index.count > 0)
    for (const attribute of Object.values(mesh.attributes)) assert.ok(attribute.array.every(Number.isFinite))
  }
  assert.equal(jetSkiModel.body.attributes.color.count, jetSkiModel.body.attributes.position.count)
})

test('both riders reach the grips and footrests, and release the bars on dismount', () => {
  for (const gender of ['girl', 'boy']) {
    const figure = buildIslander(islanderLook('test', gender))
    const { rig, root } = figure
    try {
      const idle = { time: 0, phase: 0, amount: 0 }
      poseIslander(figure, { ...idle, jetSki: true, row: 1 })
      root.position.set(0, JET_SEAT.pivotY(rig.woman, 1) - 1.1, JET_SEAT.z)
      root.updateMatrixWorld()
      for (const { side, hand } of rig.arms) {
        const palm = hand.localToWorld(new Vector3(0, -0.055, 0))
        const grip = new Vector3(side * 0.312, 1.1, 0.49)
        assert.ok(palm.distanceTo(grip) < 0.05, gender + ' hand misses grip')
      }
      for (const { ankle } of rig.legs) {
        const foot = new Box3().setFromObject(ankle, true)
        assert.ok(Math.abs(foot.min.y - 0.2) < 0.02, gender + ' foot misses deck')
        assert.ok(Math.abs(foot.getCenter(new Vector3()).x) > 0.24)
      }
      poseIslander(figure, idle)
      for (const { hand } of rig.arms) assert.equal(hand.rotation.y, 0)
    } finally {
      figure.dispose()
    }
  }
})
