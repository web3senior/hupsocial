// Run: node --import ./src/tests/achievements/loader.mjs --test src/tests/island-rim.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'

const { keepOnPlot, normalizeLayout } = await import('@/lib/islandLayout')
const { PLOT_RADIUS } = await import('@/config/islandPlots')

test('an object grown at the rim is pulled back onto the grass', () => {
  const rim = { item: 'hut', x: PLOT_RADIUS - 1.5, z: 0, rotation: 0, scale: 2 }
  assert.throws(() => normalizeLayout([rim]), /sticks out/)
  const kept = keepOnPlot(rim)
  assert.ok(kept.x < rim.x)
  assert.equal(normalizeLayout([kept]).length, 1)
})

test('an object already on the grass is left where it is', () => {
  const object = { item: 'palm', x: 2, z: -3, rotation: 0, scale: 1 }
  assert.equal(keepOnPlot(object), object)
})
