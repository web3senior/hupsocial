// Run with node --import ./src/tests/achievements/loader.mjs --test src/tests/island-portal.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPortal } from '@/components/island/portalModel'
import { PORTAL_ARRIVAL, PORTAL_REACH, SPAWN, WORLD_PORTAL, footingAt, insideSolid, mainInland, onTrail } from '@/components/island/terrain'
import { DIG_REACH, digSpots } from '@/config/islandDig'

const distance = ({ x, z }) => Math.hypot(x - WORLD_PORTAL.x, z - WORLD_PORTAL.z)

test('the portal stays inland and out of the initial direction of travel', () => {
  const { x, z } = WORLD_PORTAL
  assert.ok(mainInland(x, z) > 12)
  assert.ok(distance(SPAWN) > 3 * PORTAL_REACH)
  const ahead = (x - SPAWN.x) * Math.sin(SPAWN.facing) + (z - SPAWN.z) * Math.cos(SPAWN.facing)
  assert.ok(ahead < distance(SPAWN) * 0.5)
  assert.ok(!onTrail(x, z, 2.3))
  assert.ok(insideSolid(x, z))
})

test('the shortcut lands on clear ground in reach and facing the portal', () => {
  const { x, z, facing } = PORTAL_ARRIVAL
  const ahead = distance(PORTAL_ARRIVAL)
  assert.ok(ahead < PORTAL_REACH)
  assert.ok(footingAt(x, z).y > 0)
  assert.ok(!insideSolid(x, z, 0.6))
  assert.ok(distance({ x: x + ahead * Math.sin(facing), z: z + ahead * Math.cos(facing) }) < 0.001)
})

test('the portal preserves the numbered spot under the arch in a completed round', () => {
  assert.deepEqual(digSpots('20261220-0')[37], { i: 37, x: 4.84, z: 37.21 })
})

test('new dig rounds keep the full set of spots away from the portal prompt', () => {
  for (const day of ['20261221-0', '20261221-2', '20261222-0', '20261222-2']) {
    const spots = digSpots(day)
    assert.equal(spots.length, 48)
    assert.ok(spots.every(spot => distance(spot) > PORTAL_REACH + DIG_REACH))
  }
})

test('the merged portal has finite geometry and the opening fits inside its frame', () => {
  const arch = buildPortal()
  try {
    for (const mesh of Object.values(arch)) {
      mesh.computeBoundingBox()
      assert.ok(mesh.attributes.position.array.every(Number.isFinite))
    }
    assert.ok(arch.frame.boundingBox.containsBox(arch.window.boundingBox))
    assert.ok(arch.window.boundingBox.max.y - arch.window.boundingBox.min.y > 2)
    assert.ok(arch.runes.boundingBox.min.z > arch.window.boundingBox.max.z)
  } finally {
    for (const mesh of Object.values(arch)) mesh.dispose()
  }
})
