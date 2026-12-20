import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { buildIslander } from '@/components/island/islanderFigure'
import { poseFlamingoRider } from '@/components/island/islanderPose'
import { STARTER_KIT } from '@/config/islandDecor'
import { DECKS, PLOTS, PLOT_RADIUS, SEAL_ROCK, SWAMP, alongSegment, heightAt, plotPerks } from '@/components/island/terrain'
import { clearOfWalks, miniIslands, THEMES } from '@/components/island/miniIslands'
import { beachFurniture, beachGarden, cabana, flamingoFloat, hangout, pinwheel, signFrame, sundial } from '@/components/island/beachModels'
import { dolphinPose, dolphinRoutes, dolphinShape, flight } from '@/components/island/dolphins'
import { propDetails } from '@/components/island/propDetails'
import { beaconTower, cargo, displayTrim, flagStaff, jetty, markerTower, treasureBeach, treasureGems } from '@/components/island/harbourModels'
import { rollBall } from '@/components/island/beachBall'
import { SWIMMERS, swimmerLook, swimPose } from '@/components/island/swimLanes'

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

test('the adult locals swim clear of beaches, piers, docks and treasure sandbars', () => {
  const perks = PLOTS.map(p => plotPerks(p.id))
  const docks = [...DECKS, ...perks.map(p => p.dock).filter(Boolean)]
  const bars = perks.flatMap(p => p.sandbars)
  for (const lane of SWIMMERS) {
    for (let i = 0; i < 128; i++) {
      const time = i * Math.PI / (64 * Math.abs(lane.rate))
      const pose = swimPose({}, lane, time)
      const next = swimPose({}, lane, time + 0.01)
      assert.ok(heightAt(pose.x, pose.z) < -1.4)
      assert.ok(distance(pose, SEAL_ROCK) > SEAL_ROCK.r + 2)
      assert.ok(Math.hypot((pose.x - SWAMP.x) / (SWAMP.rx + 2), (pose.z - SWAMP.z) / (SWAMP.rz + 2)) > 1)
      assert.ok(clearOfWalks(pose, docks, 1.8))
      assert.ok(bars.every(p => distance(p, pose) > p.radius + 1.8))
      assert.ok((next.x - pose.x) * Math.sin(pose.heading) + (next.z - pose.z) * Math.cos(pose.heading) > 0)
    }
  }
})

test('one woman drifts on her back while the other four swim laps', () => {
  const floating = SWIMMERS.filter(lane => lane.floating)
  const active = SWIMMERS.filter(lane => !lane.floating)
  assert.equal(floating.length, 1)
  assert.equal(floating[0].gender, 'girl')
  assert.equal(swimmerLook(floating[0]).top, 'swimsuit')
  assert.equal(swimmerLook(floating[0], true).top, 'nude')
  assert.equal(swimmerLook(floating[0], true).bottom, 'none')
  assert.equal(active.length, 4)
  assert.ok(active.every(lane => Math.abs(lane.rate) > 3 * Math.abs(floating[0].rate)))
})

test('the flamingo neck, head and beak stay centred over the front of the ring', () => {
  const tube = flamingoFloat()
  const vertices = tube.getAttribute('position')
  const neck = new Box3()
  const head = new Box3()
  const beak = new Box3()
  const point = new Vector3()
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i)
    if (point.y > 0.35 && point.y < 0.75) neck.expandByPoint(point)
    if (point.y > 0.85) head.expandByPoint(point)
    if (point.z > 1.15) beak.expandByPoint(point)
  }
  for (const part of [neck, head, beak]) {
    assert.ok(!part.isEmpty() && part.min.z > 0)
    assert.ok(Math.abs(part.getCenter(point).x) < 0.005)
  }
  checkGeometry(tube, 'flamingo float')
})

test('the reclining rider keeps both feet beside the neck throughout the drift', () => {
  const lane = SWIMMERS.find(swimmer => swimmer.floating)
  for (const adult of [false, true]) {
    const figure = buildIslander(swimmerLook(lane, adult))
    try {
      const { rig, root } = figure
      for (const time of [0, 1.2, 3.2, 6.4, 9.6, 12.8]) {
        poseFlamingoRider(rig, time)
        root.updateMatrixWorld(true)
        // Reclining around X preserves the distance from the neck's centreline.
        for (const { ankle } of rig.legs) {
          assert.ok(new Box3().setFromObject(ankle, true).min.x > 0.16)
        }
        const [left, right] = rig.arms.map(({ hand }) => hand.getWorldPosition(new Vector3()))
        assert.ok(left.x < -0.4 && left.x > -0.6)
        assert.ok(right.distanceTo(rig.head.getWorldPosition(new Vector3())) < 0.2)
      }
    } finally {
      figure.dispose()
    }
  }
})

test('swimwear is the default and only the designated adult looks change on opt-in', () => {
  assert.equal(SWIMMERS.length, 5)
  assert.equal(SWIMMERS.filter(lane => lane.nude).length, 3)
  for (const lane of SWIMMERS) {
    const regular = swimmerLook(lane)
    const enabled = swimmerLook(lane, true)
    assert.equal(regular.shoes, 'bare')
    assert.ok(regular.top === 'swimsuit' || (regular.top === 'shirtless' && regular.bottom === 'board' && !regular.woman))
    assert.equal(enabled.top, lane.nude ? 'nude' : regular.top)
    assert.equal(swimmerLook(lane, false).top, regular.top)
  }
})

test('each mini island has a stable theme and dry plantings outside the build area', () => {
  const layouts = miniIslands()
  assert.equal(layouts.length, 36)
  assert.deepEqual(layouts.map(p => p.id), PLOTS.map(p => p.id))
  assert.equal(THEMES.length, 6)
  for (const theme of THEMES) assert.equal(layouts.filter(p => p.theme === theme).length, 6)
  for (const { id, lawn, spots, reefs } of layouts) {
    const { dock, flag, tv, gems, sandbars } = plotPerks(id)
    const walks = dock ? [...DECKS, dock] : DECKS
    assert.equal(spots.length, 9)
    assert.equal(reefs.length, 5)
    for (const point of spots) {
      assert.ok(distance(point, lawn) > PLOT_RADIUS + 1)
      assert.ok(heightAt(point.x, point.z) > 0)
      assert.ok(clearOfWalks(point, walks, 1.65))
      assert.ok(distance(point, tv) > 2 && distance(point, flag) > 2)
      assert.ok(gems.every(gem => distance(point, gem) > 0.85))
    }
    for (const reef of reefs) {
      assert.ok(heightAt(reef.x, reef.z) < -0.85)
      assert.ok(clearOfWalks(reef, walks, 1.6))
      assert.ok(sandbars.every(bar => distance(reef, bar) > bar.radius + 1.8))
    }
  }
})

test('all owners can unlock a dock and both Treasure Coast sandbars', () => {
  const bars = []
  for (const { id } of PLOTS) {
    const { dock, gems, sandbars } = plotPerks(id)
    assert.ok(dock && gems.length > 0)
    assert.deepEqual(sandbars.map(bar => bar.kind), [0, 1], `Island ${id}`)
    for (const bar of sandbars) {
      assert.ok(heightAt(bar.x, bar.z) < -0.3)
      assert.ok(clearOfWalks(bar, [...DECKS, dock], bar.radius + 1.99))
      assert.ok(bars.every(other => distance(bar, other) > bar.radius + other.radius))
      bars.push(bar)
    }
  }
})

test('temporary beach scenes leave the arrival point, sign and bridge approaches clear', () => {
  for (const { scene, cabana, ball, board, lawn } of miniIslands()) {
    const scale = 1 + 2.5 / Math.hypot(lawn.x, lawn.z)
    const arrival = { x: lawn.x * scale, z: lawn.z * scale }
    assert.ok(distance(cabana, scene) > 9)
    assert.ok(distance(arrival, ball) > 1.5)
    for (const p of [scene, cabana]) {
      assert.ok(distance(p, board) > 4)
      assert.ok(distance(p, arrival) > 4)
      assert.ok(heightAt(p.x, p.z) > 1)
      for (const { start, end } of DECKS) {
        for (const landing of [start, end]) {
          if (distance(landing, lawn) >= 11) continue
          assert.ok(alongSegment(p.x, p.z, lawn, landing).distance > 2.4)
        }
      }
    }
  }
})

function checkGeometry(geometry, label) {
  assert.ok(geometry?.index?.count > 0, label)
  assert.equal(geometry.groups.length, 0, label)
  for (const key of ['position', 'normal', 'color']) {
    const attr = geometry.getAttribute(key)
    assert.equal(attr.count, geometry.attributes.position.count, label)
    assert.ok(attr.array.every(Number.isFinite), label)
  }
  geometry.dispose()
}

test('island models and build palette trim produce a single painted mesh per item', () => {
  for (const theme of THEMES) {
    checkGeometry(hangout(theme), theme.scene)
    checkGeometry(cabana(theme), theme.scene)
  }
  for (const kind of ['shell', 'garden', 'reef']) checkGeometry(beachGarden(kind), kind)
  checkGeometry(sundial(), 'compass')
  checkGeometry(pinwheel(), 'windmill')
  checkGeometry(dolphinShape(), 'dolphin')
  checkGeometry(flagStaff(6.2, false), 'flagpole')
  checkGeometry(flagStaff(6.2, true), 'golden flagpole')
  checkGeometry(beaconTower(), 'beacon')
  checkGeometry(signFrame({ width: 3.1, height: 1.12, centre: 2.02 }, '#fea133', true), 'golden sign')
  checkGeometry(markerTower(), 'marker')
  checkGeometry(treasureBeach(), 'sandbar')
  checkGeometry(treasureGems('#df79ff'), 'treasure gems')
  checkGeometry(cargo(true), 'crate')
  checkGeometry(cargo(false), 'barrel')
  checkGeometry(displayTrim(2.84, 1.7, 0.12), 'TV')
  checkGeometry(displayTrim(1.38, 0.91, 0.09), 'easel')
  const { dock } = plotPerks(3)
  checkGeometry(jetty(dock.width, distance(dock.start, dock.end)), 'dock')
  const drops = { children: [-1, 0, 1].map(i => ({ position: { x: i * 0.034, z: 0 } })) }
  const animated = new Set(['palm', 'torch', 'campfire', 'lamp', 'hut'])
  for (const { id, globe } of STARTER_KIT) {
    if (animated.has(id)) continue
    checkGeometry(globe ? propDetails(globe.type, drops, 9) : beachFurniture(id), id)
  }
})

test('kicking launches the beach ball once, then it bounces and settles even at low frame rates', () => {
  for (const fps of [15, 60, 120]) {
    const ball = { x: 1, z: 1, home: { x: 1, z: 1 }, cabana: { turn: 0 }, y: 0, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, ready: true }
    const visitor = { x: 1, z: 0.5 }
    let peak = 0
    let range = 0
    let bounced = false
    for (let frame = 0; frame < 9 * fps; frame++) {
      const wasFalling = ball.vy < 0
      rollBall(ball, visitor, 1 / fps)
      if (wasFalling && ball.vy > 0) bounced = true
      peak = Math.max(peak, ball.y)
      range = Math.max(range, distance(ball, ball.home))
      assert.ok(ball.y >= 0)
    }
    assert.ok(peak > 1 && peak < 1.2 && bounced)
    assert.ok(range > 1.7 && range < 2.3)
    assert.equal(distance(ball, ball.home), 0)
    assert.equal(rollBall(ball, visitor, 1 / fps), false)
    rollBall(ball, null, 1 / fps)
    assert.ok(rollBall(ball, visitor, 1 / fps))
  }
})

test('dolphin pairs stay over deep water and meet the swimming route at both ends of a leap', () => {
  const routes = dolphinRoutes()
  assert.equal(routes.length, 12)
  const docks = [...DECKS, ...PLOTS.map(p => plotPerks(p.id).dock).filter(Boolean)]
  for (const route of routes) {
    assert.ok(clearOfWalks(route, docks, 8))
    for (const calf of [true, false]) {
      for (let k = 0; k < 100; k++) {
        const pose = dolphinPose({}, route, k * 0.08, -1, calf)
        assert.ok(heightAt(pose.x, pose.z) < -1.6)
      }
      const top = dolphinPose({}, route, 1, flight / 2, calf)
      assert.ok(top.y > 1.6 && top.y < 1.7)
      for (const t of [0, flight]) {
        const end = dolphinPose({}, route, t, t, calf)
        const swim = dolphinPose({}, route, t, -1, calf)
        assert.ok(distance(end, swim) < 1e-8 && Math.abs(end.y) < 1e-8)
      }
    }
  }
})
