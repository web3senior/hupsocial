// Run with node --import ./src/tests/achievements/loader.mjs --test src/tests/island-map.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { mapView } from '@/components/island/mapView'
import { clearDigSites, groundCover, onGreenSlope } from '@/components/island/islandSurface'
import { COVE_TILE, MAIN_TILE, shorelineTile } from '@/components/island/shoreline'
import { CAVE, CLUB, CREEK_FADE_START, CREEK_OUTLET, FALLS, ISLETS, PIER, PLOTS, SEA_SURFACE, SKULL_COVE, STREAM, VOLCANO, creekSurface, heightAt, islandProps, onTrail } from '@/components/island/terrain'

for (const [name, tile] of [['the main and mini islands', MAIN_TILE], ['Skull Cove', COVE_TILE]]) {
  test(`the waterline matches the beach triangles around ${name}`, () => {
    const { geometry, depth } = shorelineTile(tile)
    try {
      const { width, height, data } = depth.image
      const vertices = geometry.attributes.position
      assert.equal(width, tile.segments + 1)
      assert.equal(height, width)
      assert.equal(data.length, vertices.count)
      assert.equal(depth.flipY, false)
      let crossings = 0
      for (let z = 0; z < tile.segments; z++) {
        for (let x = 0; x < tile.segments; x++) {
          // Both triangles share the diagonal from bottom left to top right.
          const a = z * width + x + width
          const b = z * width + x + 1
          const ya = vertices.getY(a)
          const yb = vertices.getY(b)
          if ((ya - SEA_SURFACE) * (yb - SEA_SURFACE) >= 0) continue
          assert.ok(data[a] * data[b] < 0)
          const t = (SEA_SURFACE - ya) / (yb - ya)
          assert.ok(Math.abs(data[a] * (1 - t) + data[b] * t) < 1e-6)
          const u = (vertices.getX(a) - tile.x) / tile.size + 0.5
          const v = (vertices.getZ(b) - tile.z) / tile.size + 0.5
          assert.ok(Math.abs(u - x / tile.segments) < 1e-6)
          assert.ok(Math.abs(v - z / tile.segments) < 1e-6)
          crossings++
        }
      }
      assert.ok(crossings > 0)
    } finally {
      geometry.dispose()
      depth.dispose()
    }
  })
}

test('the creek fades inside its flooded bed and never lies on the ocean plane', () => {
  const rows = creekSurface()
  assert.ok(rows.length < STREAM.length)
  assert.ok(rows.every(row => row.y > SEA_SURFACE))
  assert.equal(rows.at(-1).y, CREEK_OUTLET)
  const fade = rows.filter(row => row.y <= CREEK_FADE_START)
  assert.ok(fade.length >= 3)
  for (const [i, row] of fade.entries()) {
    assert.ok(heightAt(row.x, row.z) < SEA_SURFACE)
    if (i) assert.ok(row.y < fade[i - 1].y)
  }
})

function project(aspect, overview) {
  const view = mapView(aspect, overview)
  const camera = new PerspectiveCamera(view.fov, aspect, 0.1, 2600)
  camera.position.set(...view.position)
  camera.lookAt(...view.target)
  camera.updateMatrixWorld()
  return ({ x, z }, y = heightAt(x, z)) => new Vector3(x, y, z).project(camera)
}

function visible(point) {
  assert.ok(Math.abs(point.x) < 0.95 && Math.abs(point.y) < 0.95 && Math.abs(point.z) < 1, point.toArray().join(', '))
}

test('lower summit keeps a raised rim above the lava and the foothill landmarks', () => {
  const { x, z } = VOLCANO
  const rim = heightAt(x + 6.5, z)
  const floor = heightAt(x, z)
  assert.ok(rim > 23 && rim < 28)
  assert.ok(rim - floor > 7)
  for (const point of [CAVE, FALLS]) assert.ok(heightAt(point.x, point.z) < floor)
})

for (const aspect of [360 / 800, 768 / 1024, 1, 16 / 9, 21 / 9]) {
  test(`map frames the crater, cave and pool at aspect ${aspect}`, () => {
    const point = project(aspect, false)
    const peak = point({ x: VOLCANO.x, z: VOLCANO.z - 6 })
    const cave = point(CAVE)
    const pool = point(FALLS)
    assert.ok(cave.x < peak.x && peak.x < pool.x)
    assert.ok(peak.y > cave.y && peak.y > pool.y)
    visible(peak)
    visible(point({ x: CAVE.x - 4, z: CAVE.z }))
    visible(point({ x: FALLS.x + 4 * FALLS.scale, z: FALLS.z }))
  })

  test(`overview includes the outer destinations at aspect ${aspect}`, () => {
    const point = project(aspect, true)
    for (const site of [...PLOTS, ...ISLETS, PIER.end, SKULL_COVE, CLUB]) visible(point(site))
  })
}

test('meadow details follow the terrain and stay off paths and the creek', () => {
  const trees = islandProps().trees.filter(onGreenSlope)
  const cover = groundCover(trees)
  assert.deepEqual(groundCover(trees), cover)
  for (const group of Object.values(cover)) {
    assert.ok(group.length)
    for (const { x, y, z } of group) {
      assert.equal(y, heightAt(x, z))
      assert.equal(onTrail(x, z), false)
    }
  }
})

test('relocating a dig spot clears the new spot without permanently removing vegetation', () => {
  const cover = groundCover(islandProps().trees.filter(onGreenSlope))
  const [shrub] = cover.shrubs
  const site = { x: shrub.x + 0.5, z: shrub.z }
  const visible = clearDigSites(cover, [site])
  assert.ok(!visible.shrubs.includes(shrub))
  for (const plant of Object.values(visible).flat()) {
    assert.ok(Math.hypot(plant.x - site.x, plant.z - site.z) > plant.size + 1)
  }
  assert.ok(clearDigSites(cover, [{ x: site.x + 8, z: site.z }]).shrubs.includes(shrub))
})
