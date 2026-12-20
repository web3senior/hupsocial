import assert from 'node:assert/strict'
import test from 'node:test'
import { LinearMipmapLinearFilter, Mesh, Raycaster, RepeatWrapping, Vector3 } from 'three'
import { FALLS, creekSurface, fallsFrame, fallsPoolY, heightAt, insideSolid, streamDistance } from '@/components/island/terrain'
import { fishingSpotAt } from '@/config/islandFish'
import { FROGS, PADS, POOL_RADIUS, SPLASH_Z, ducklingPath, duckweedTexture, lilyPad, marshBank, padLift, treeFrog } from '@/components/island/marshModels'

const poolY = (fallsPoolY() - heightAt(FALLS.x, FALLS.z)) / FALLS.scale

test('the downsized pool meets the creek and leaves a walkable fishing bank', () => {
  const outlet = fallsFrame(0.19, 3.83)
  assert.ok(streamDistance(outlet.x, outlet.z) < 0.4)
  const rows = creekSurface()
  assert.ok(rows[0].y < fallsPoolY())
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]
    const b = rows[i]
    // Both banks must advance through the bend without folding back on themselves.
    for (const side of [-1, 1]) {
      const dx = b.x - a.x + side * (b.sideX - a.sideX)
      const dz = b.z - a.z + side * (b.sideZ - a.sideZ)
      assert.ok(dx * (a.sideZ + b.sideZ) - dz * (a.sideX + b.sideX) > 0)
    }
  }
  const bank = fallsFrame(4.85, 0)
  assert.ok(!insideSolid(bank.x, bank.z))
  assert.equal(fishingSpotAt(bank.x, bank.z), 'pool')
})

function checkMesh(geometry) {
  const count = geometry.attributes.position.count
  assert.ok(count > 0)
  assert.ok(geometry.index.count > 0 && geometry.index.array.every(i => i < count))
  for (const key of ['position', 'color', 'normal']) {
    assert.equal(geometry.attributes[key].count, count)
    assert.ok(geometry.attributes[key].array.every(Number.isFinite))
  }
}

test('the frog perches rest on open pads or the actual tops of mossy stones', () => {
  const bank = marshBank(poolY)
  const mesh = new Mesh(bank.rock)
  try {
    checkMesh(bank.rock)
    checkMesh(bank.plants)
    const pads = PADS.filter(([, , , flower]) => !flower)
    const perches = pads.map(([x, z]) => ({ x, z })).concat(bank.stones)
    assert.equal(new Set(FROGS.map(frog => frog.perch)).size, FROGS.length)
    const smallestPad = Math.min(...pads.map(([, , r]) => r))
    for (const frog of FROGS) {
      assert.ok(perches[frog.perch])
      const { body, eye, leg } = treeFrog(frog)
      body.computeBoundingBox()
      // Leave at least half the pad's diameter clear around each frog.
      assert.ok(body.boundingBox.getSize(new Vector3()).x * frog.size <= smallestPad)
      for (const part of [body, eye, leg]) {
        checkMesh(part)
        part.dispose()
      }
    }
    for (const { x, y, z } of bank.stones) {
      const ray = new Raycaster(new Vector3(x, 8, z), new Vector3(0, -1, 0))
      assert.ok(y > poolY)
      assert.ok(Math.abs(ray.intersectObject(mesh)[0].point.y - y) < 0.001)
    }
  } finally {
    mesh.material.dispose()
    bank.rock.dispose()
    bank.plants.dispose()
  }
})

test('the duckling swims clear of lilies, the falls and the stone rim for a full circuit', () => {
  for (let i = 0; i <= 256; i++) {
    const { x, z, turn } = ducklingPath(i / 256 * Math.PI * 2 / 0.33)
    assert.ok(Number.isFinite(turn))
    assert.ok(Math.hypot(x, z) < POOL_RADIUS - 0.5)
    assert.ok(Math.abs(z - SPLASH_Z) > 0.9)
    for (const [px, pz, radius] of PADS) assert.ok(Math.hypot(x - px, z - pz) > radius + 0.25)
  }
})

test('the curled lilies stay inside the pool and bob above the water', () => {
  PADS.forEach((pad, index) => {
    const leaf = lilyPad(pad, index)
    checkMesh(leaf)
    leaf.dispose()
    assert.ok(Math.hypot(pad[0], pad[1]) + pad[2] < POOL_RADIUS)
    for (let t = 0; t < 10; t += 0.1) assert.ok(padLift(index, t) > 0.02)
  })
})

test('duckweed placement is stable and uses filtered detail at a distance', () => {
  const a = duckweedTexture()
  const b = duckweedTexture()
  assert.deepEqual(a.image.data, b.image.data)
  assert.ok(a.image.data.some(value => value > 0) && a.image.data.includes(0))
  assert.equal(a.wrapS, RepeatWrapping)
  assert.equal(a.wrapT, RepeatWrapping)
  assert.equal(a.generateMipmaps, true)
  assert.equal(a.minFilter, LinearMipmapLinearFilter)
  a.dispose()
  b.dispose()
})
