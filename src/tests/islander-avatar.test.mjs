// Run with node --import ./src/tests/achievements/loader.mjs --test src/tests/islander-avatar.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { buildIslander, islanderLook, LOOK_CHOICES, styleText } from '@/components/island/islanderFigure'
import { advanceStride, followWalker, poseGait, WALK_SPEED } from '@/components/island/islanderGait'
import { blinkEyes, framePreview, heroPose, soleHeight } from '@/components/island/islanderPose'
import { keepOwned } from '@/config/islandWardrobe'
import { skinMaterial } from '@/components/island/islanderBody'
import { buildGlobeProp, disposeGlobeProp } from '@/components/island/propKit'

test('stride timing survives frame rate changes, sprinting and blocked movement', () => {
  function simulate(fps) {
    const stride = { phase: 0, amount: 0 }
    const step = speed => advanceStride(stride, speed / fps, 1 / fps, false)
    for (let i = 0; i < fps; i++) step(WALK_SPEED)
    const walk = stride.phase
    assert.ok(stride.amount > 0.99 && stride.run === 0)
    step(WALK_SPEED * 2.2)
    assert.ok(stride.phase > walk && stride.run < 0.1)
    for (let i = 1; i < fps; i++) step(WALK_SPEED * 2.2)
    assert.ok(stride.phase > walk * 2 && stride.run > 0.99)
    step(0)
    assert.ok(stride.amount > 0.5 && stride.amount < 1)
    for (let i = 1; i < fps; i++) step(0)
    assert.ok(stride.amount < 0.001 && stride.run < 0.001)
    return stride.phase
  }
  const baseline = simulate(60)
  for (const fps of [30, 120]) assert.ok(Math.abs(simulate(fps) - baseline) < 0.05)
})

test('irregular presence updates preserve forward motion and map trips skip the stride', () => {
  function simulate(fps) {
    const p = { x: 0, y: 0, z: 0, f: Math.PI - 0.1 }
    const target = { ...p, f: -Math.PI + 0.1 }
    for (const interval of [3, 2, 4, 3, 4, 2, 3, 3]) {
      const frames = interval * fps / 30
      target.x += WALK_SPEED * interval / 30
      for (let i = 0; i < frames; i++) {
        const x = p.x
        const moved = followWalker(p, target, 1 / fps)
        assert.ok(moved > 0 && p.x > x && p.x < target.x)
        assert.ok(Math.abs(p.f - Math.PI) <= 0.101)
      }
    }
    return p
  }
  const p = simulate(60)
  for (const fps of [30, 120]) assert.ok(Math.abs(simulate(fps).x - p.x) < 1e-8)
  const jump = { x: 50, y: 1, z: -30, f: 0 }
  assert.equal(followWalker(p, jump, 1 / 60), 0)
  assert.equal(followWalker(p, jump, 1 / 60), 0)
  assert.deepEqual([p.x, p.y, p.z], [50, 1, -30])
})

for (const gender of ['boy', 'girl']) {
  test(`${gender} keeps one body, face and skeleton layout across all wardrobe cuts`, () => {
    const base = buildIslander(islanderLook('coral', gender, 't=tee;b=shorts'))
    const template = base.root.getObjectByName('Islander body')
    try {
      for (const top of LOOK_CHOICES.top[gender]) {
        const look = islanderLook('coral', gender, styleText({ top, bottom: 'board' }), true)
        const avatar = buildIslander(look)
        try {
          const mesh = avatar.root.getObjectByName('Islander body')
          assert.ok(mesh.geometry === template.geometry, top)
          assert.ok(mesh.skeleton !== template.skeleton, top)
          assert.ok(mesh.material !== template.material, top)
          assert.ok(avatar.root.scale.equals(base.root.scale), top)
          assert.ok(avatar.rig.head.scale.equals(base.rig.head.scale), top)
          assert.ok(avatar.rig.head.position.equals(base.rig.head.position), top)
          assert.equal(avatar.height, base.height, top)
          mesh.skeleton.boneInverses.forEach((bind, i) => {
            assert.ok(bind.equals(template.skeleton.boneInverses[i]), top)
          })
          assert.equal(Boolean(avatar.root.getObjectByName('Adult male detail')), gender === 'boy' && top === 'nude')
        } finally {
          avatar.dispose()
        }
      }
    } finally {
      base.dispose()
    }
  })

  test(`${gender} walking alternates support smoothly and running clears the ground`, () => {
    const avatar = buildIslander(islanderLook('kai', gender, styleText({ top: 'tee', shoes: gender === 'boy' ? 'runner' : null })))
    const { rig, root } = avatar
    try {
      for (const run of [0, 1]) {
        let lastBend
        let maxHeight = 0
        const [left, right] = rig.legs
        for (let frame = 0; frame <= 120; frame++) {
          poseGait(avatar, { phase: Math.PI * frame / 60, amount: 1, run, time: 0 })
          root.updateMatrixWorld(true)
          const a = new Box3().setFromObject(left.ankle, true)
          const b = new Box3().setFromObject(right.ankle, true)
          const floor = Math.min(a.min.y, b.min.y)
          assert.ok(floor > -0.005 && floor < (run ? 0.06 : 0.01))
          maxHeight = Math.max(maxHeight, floor)
          if (frame === 30) assert.ok(a.min.y < 0.01 && b.min.y > 0.06 && rig.pelvis.position.x < 0)
          if (frame === 90) assert.ok(b.min.y < 0.01 && a.min.y > 0.06 && rig.pelvis.position.x > 0)
          const bend = left.knee.rotation.x
          if (lastBend !== undefined) assert.ok(Math.abs(bend - lastBend) < (run ? 0.15 : 0.1))
          lastBend = bend
        }
        if (run) assert.ok(maxHeight > 0.015)
      }
    } finally {
      avatar.dispose()
    }
  })

  test(`all hair choices build a finite, articulated ${gender} avatar`, () => {
    const signatures = new Set()
    for (const [i, hair] of LOOK_CHOICES.hair[gender].entries()) {
      const style = styleText({ hair, top: ['tee', 'tank', 'crop'][i % 3], bottom: ['board', 'denim', 'chino', 'shorts'][i % 4] })
      const look = islanderLook('islander', gender, style)
      assert.equal(look.hair, hair)
      const { rig, root, dispose } = buildIslander(look)
      try {
        assert.equal(rig.woman, gender === 'girl')
        assert.equal(rig.flow.parent, rig.head)
        assert.equal(rig.eyes.children.length, 1)
        heroPose(rig, 0.6)
        const box = new Box3().setFromObject(root, true)
        assert.ok(Math.abs(box.min.y) < 0.003)
        assert.ok(box.max.y > 1.9 && box.max.y < 2.15)
        const bounds = new Box3().setFromObject(rig.head, true)
        signatures.add([...bounds.min.toArray(), ...bounds.max.toArray()].join(','))
        rig.head.traverse(node => {
          if (!node.isMesh || !node.material.vertexColors) return
          const { position, normal, color } = node.geometry.attributes
          assert.equal(color.count, position.count)
          assert.equal(normal.count, position.count)
          for (const attr of [position, normal, color]) assert.ok(attr.array.every(Number.isFinite))
        })
      } finally {
        dispose()
      }
    }
    assert.equal(signatures.size, LOOK_CHOICES.hair[gender].length)
  })

  test(`${gender} players have proportional hands and mirrored, individually detailed toes`, () => {
    const look = islanderLook('coral', gender, 't=tee;b=shorts;s=5;o=0')
    const player = buildIslander(look)
    try {
      const { root, rig } = player
      root.updateMatrixWorld(true)
      assert.deepEqual(root.scale.toArray(), [1.06, 1.06, 1.06])
      for (const { hand } of rig.arms) {
        const bounds = new Box3().setFromObject(hand, true)
        const length = bounds.getSize(new Vector3()).y
        assert.ok(length > 0.16 && length < 0.23)
      }
      for (const { ankle, side } of rig.legs) {
        const bounds = new Box3().setFromObject(ankle, true)
        const length = bounds.getSize(new Vector3()).z
        assert.ok(length > 0.26 && length < 0.3)
        assert.ok(Math.abs(bounds.min.y) < 0.001)
        // On this skin tone the five nails are lighter than the surrounding
        // foot. Check their separation and that the longest toe is medial.
        const nails = new Set()
        let tip = -Infinity
        let tipX
        ankle.traverse(node => {
          if (!node.isMesh || !node.material.vertexColors) return
          const { position, normal, color } = node.geometry.attributes
          for (const attr of [position, normal, color]) assert.ok(attr.array.every(Number.isFinite))
          for (let i = 0; i < position.count; i++) {
            if (color.getX(i) > 0.4) nails.add(position.getX(i))
            if (position.getZ(i) > tip) {
              tip = position.getZ(i)
              tipX = position.getX(i)
            }
          }
        })
        const across = [...nails].sort((a, b) => a - b)
        assert.equal(across.filter((x, i) => !i || x - across[i - 1] > 0.004).length, 5)
        assert.ok(side * tipX < 0)
      }
    } finally {
      player.dispose()
    }
  })

  test(`${gender} shoes meet the ground in the preview and while rolling onto the toe`, () => {
    for (const shoes of [null, 'hiTop', 'runner']) {
      const style = styleText({ top: 'tee', bottom: 'board', shoes })
      const { root, rig, dispose } = buildIslander(islanderLook('kai', gender, style))
      try {
        heroPose(rig, 0)
        heroPose(rig, 1)
        assert.ok(Math.abs(new Box3().setFromObject(root, true).min.y) < 0.003)
        rig.legs[0].ankle.rotation.x += 0.35
        root.position.y = -soleHeight(rig) * root.scale.y
        root.updateMatrixWorld(true)
        const lower = Math.min(...rig.legs.map(({ ankle }) => new Box3().setFromObject(ankle, true).min.y))
        assert.ok(Math.abs(lower) < 0.01)
      } finally {
        dispose()
      }
    }
  })

  test(`the ${gender} adult style respects the viewer setting and moves with the rig`, () => {
    const covered = islanderLook('isla', gender, 't=nude')
    assert.equal(covered.top, gender === 'girl' ? 'bikini' : 'shirtless')
    assert.notEqual(covered.bottom, 'none')
    const look = islanderLook('isla', gender, 't=nude', true)
    assert.equal(look.top, 'nude')
    assert.equal(look.bottom, 'none')
    const avatar = buildIslander(look)
    const other = buildIslander(look)
    try {
      const mesh = avatar.root.getObjectByName('Islander body')
      const copy = other.root.getObjectByName('Islander body')
      assert.ok(mesh.isSkinnedMesh)
      assert.ok(mesh.geometry === copy.geometry)
      assert.ok(mesh.skeleton !== copy.skeleton)
      const { bones } = mesh.skeleton
      assert.equal(bones.length, 14)
      const { position, normal, color, skinWeight, skinIndex } = mesh.geometry.attributes
      for (const attr of [position, normal, color, skinWeight, skinIndex]) {
        assert.equal(attr.count, position.count)
        assert.ok(attr.array.every(Number.isFinite))
      }
      assert.ok(skinIndex.array.every(joint => joint < bones.length))
      for (let i = 0; i < position.count; i++) {
        const total = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)
        assert.ok(Math.abs(total - 1) < 1e-6)
      }
      const elbow = bones.indexOf(avatar.rig.arms[0].elbow)
      const vertex = skinIndex.array.findIndex((joint, i) => joint === elbow && skinWeight.array[i] > 0.9)
      assert.ok(vertex >= 0)
      const index = Math.floor(vertex / skinIndex.itemSize)
      const rest = mesh.getVertexPosition(index, new Vector3())
      heroPose(avatar.rig, 0.4)
      avatar.root.updateMatrixWorld(true)
      const posed = mesh.getVertexPosition(index, new Vector3())
      assert.ok(posed.distanceTo(rest) > 0.01)
      assert.ok(copy.getVertexPosition(index, new Vector3()).equals(rest))
      const box = new Box3().setFromObject(avatar.root, true)
      assert.ok(box.min.y > -0.12 && box.min.y < 0.12)
      assert.ok(box.max.y > 1.8 && box.max.y < 2.3)
    } finally {
      avatar.dispose()
      other.dispose()
    }
  })
}

test('the adult male detail follows the pelvis and is absent for viewers with adult looks off', () => {
  const style = styleText({ top: 'nude', bottom: 'tie' })
  const look = islanderLook('coral', 'boy', style, true)
  const fallback = islanderLook('coral', 'boy', style, false)
  assert.equal(look.shoes, 'bare')
  assert.equal(fallback.bottom, 'tie')
  const adult = buildIslander(look)
  const covered = buildIslander(fallback)
  try {
    const detail = adult.root.getObjectByName('Adult male detail')
    assert.ok(detail.parent === adult.rig.pelvis)
    assert.ok(detail.children.length > 0)
    assert.ok(!covered.root.getObjectByName('Adult male detail'))
    assert.ok(covered.root.getObjectByName('Islander body').material !== adult.root.getObjectByName('Islander body').material)
  } finally {
    adult.dispose()
    covered.dispose()
  }
})

test('Western pieces survive wardrobe filtering and keep the standard rig', () => {
  const style = styleText({ hair: 'sidePony', hat: 'trailHat', shoes: 'trailBoots' })
  assert.equal(keepOwned(style, new Set()), style)
  const look = islanderLook('coral', 'girl', style)
  assert.equal(look.hair, 'sidePony')
  const avatar = buildIslander(look)
  try {
    for (const [part, slot] of [[avatar.rig.head, 'hat'], ...avatar.rig.legs.map(leg => [leg.knee, 'shoes'])]) {
      assert.ok(part.getObjectByProperty('isMesh', true))
      let found = false
      part.traverse(node => { if (node.userData.slot === slot) found = true })
      assert.ok(found, slot)
    }
  } finally {
    avatar.dispose()
  }
})

test('paired sunbathers rest face down and stay within their towels as one foot swings', () => {
  for (const variant of [0, 1, 2]) {
    const { object, animators } = buildGlobeProp('sunbatherFront', { variant })
    try {
      const body = object.getObjectByName('Islander body')
      const pelvis = body.skeleton.bones[0]
      const heights = []
      for (let time = 0; time < 8; time += 0.5) {
        for (const animate of animators) animate(time)
        object.updateMatrixWorld(true)
        assert.ok(pelvis.getWorldDirection(new Vector3()).y < -0.99)
        const bounds = new Box3().setFromObject(pelvis, true)
        assert.ok(Math.abs(bounds.min.y - 0.03) < 0.01)
        assert.ok(bounds.min.z > -0.415 && bounds.max.z < 0.415)
        assert.ok(bounds.min.x > -1.1 && bounds.max.x < 1.1)
        heights.push(bounds.max.y)
      }
      const range = Math.max(...heights) - Math.min(...heights)
      assert.ok(variant === 1 ? range > 0.05 : range < 0.02)
    } finally {
      disposeGlobeProp(object)
    }
  }
})

for (const [type, gender] of [['beachWoman', 'girl'], ['beachMan', 'boy'], ['yogaGirl', 'girl'], ['sunbatherFront', 'girl']]) {
  test(`${type} shares the player template through animation and cleanup`, () => {
    const avatar = buildIslander(islanderLook('coral', gender, 't=tee'))
    const template = avatar.root.getObjectByName('Islander body')
    const { object, animators } = buildGlobeProp(type, { variant: 1 })
    const body = object.getObjectByName('Islander body')
    const disposed = new Set()
    const track = event => disposed.add(event.target)
    try {
      assert.ok(body.geometry === template.geometry)
      assert.ok(body.skeleton !== template.skeleton)
      body.geometry.addEventListener('dispose', track)
      body.material.addEventListener('dispose', track)
      for (let time = 0; time < 150; time += 1.5) {
        for (const animate of animators) animate(time, 1 / 60, 0.02)
        object.updateMatrixWorld(true)
        for (const joint of body.skeleton.bones) assert.ok(joint.matrixWorld.elements.every(Number.isFinite))
      }
      const scale = body.getWorldScale(new Vector3())
      assert.ok(scale.distanceTo(avatar.root.scale) < 1e-6)
    } finally {
      disposeGlobeProp(object)
      template.geometry.removeEventListener('dispose', track)
      body?.material.removeEventListener('dispose', track)
      avatar.dispose()
    }
    assert.ok(disposed.has(body.material))
    assert.ok(!disposed.has(template.geometry))
  })
}

test('the adult female style keeps its finish, bare feet and wardrobe overrides behind the viewer preference', () => {
  const style = styleText({ top: 'nude', hair: 'bob', skin: 3 })
  const fallback = islanderLook('coral', 'girl', style, false)
  const adult = islanderLook('coral', 'girl', style, true)
  const dressed = islanderLook('coral', 'girl', styleText({ top: 'tee', bottom: 'denim' }), true)
  assert.equal(fallback.top, 'bikini')
  assert.equal(fallback.shoes, 'flipflops')
  assert.equal(dressed.shoes, 'flipflops')
  assert.equal(adult.shoes, 'bare')
  const shoes = islanderLook('coral', 'girl', styleText({ top: 'nude', shoes: 'runner', skin: 3 }), true)
  assert.equal(shoes.wear.shoes.id, 'runner')
  const barefoot = buildIslander(adult)
  const shod = buildIslander(shoes)
  const covered = buildIslander(fallback)
  try {
    const body = barefoot.root.getObjectByName('Islander body')
    const fallbackBody = covered.root.getObjectByName('Islander body')
    assert.ok(fallbackBody.geometry === body.geometry)
    assert.ok(fallbackBody.material !== body.material)
    assert.notEqual(body.material.onBeforeCompile, skinMaterial(fallback).onBeforeCompile)
    assert.equal(skinMaterial(adult, '#ffffff'), skinMaterial(fallback, '#ffffff'))
    const shader = { vertexShader: '#include <color_vertex>' }
    body.material.onBeforeCompile(shader)
    assert.match(shader.vertexShader, /vColor\.rgb \*=/)
    assert.ok(covered.rig.head.scale.equals(barefoot.rig.head.scale))
    assert.ok(body.material === shod.root.getObjectByName('Islander body').material)
    assert.equal(body.material.color.getHexString(), adult.skin.slice(1))
    for (const avatar of [barefoot, shod]) {
      heroPose(avatar.rig, 0.6)
      const bounds = new Box3().setFromObject(avatar.root, true)
      assert.ok(Math.abs(bounds.min.y) < 0.01)
      for (const { ankle } of avatar.rig.legs) {
        let shoe = false
        ankle.traverse(node => { if (node.userData.slot === 'shoes') shoe = true })
        assert.equal(shoe, avatar === shod)
      }
    }
  } finally {
    barefoot.dispose()
    shod.dispose()
    covered.dispose()
  }
})

test('the preview keeps tall hats and the front edge of the pad in frame', () => {
  const camera = new PerspectiveCamera(29, 0.55, 0.01, 30)
  for (const hat of ['cap', 'elfHat']) {
    const style = styleText({ top: 'tee', bottom: 'chino', hat })
    const { height, rig, root, dispose } = buildIslander(islanderLook('kai', 'boy', style))
    try {
      framePreview(camera, height)
      camera.updateMatrixWorld(true)
      heroPose(rig)
      for (let i = 0; i < 8; i++) {
        root.rotation.y = Math.PI * i / 4
        root.updateMatrixWorld(true)
        const head = new Box3().setFromObject(rig.head, true)
        assert.ok(head.max.clone().project(camera).y < 1)
      }
      assert.ok(new Vector3(0, -0.07, 0.49).project(camera).y > -1)
    } finally {
      dispose()
    }
  }
})

test('the preview and walker can close and reopen the same eyes without disturbing the rig', () => {
  const { rig, dispose } = buildIslander(islanderLook('isla', 'girl', 't=tee;b=shorts;h=ponytail'))
  try {
    heroPose(rig, 0)
    const head = rig.head.rotation.clone()
    blinkEyes(rig, 1, 1)
    assert.equal(rig.lids.visible, true)
    assert.equal(rig.eyes.visible, false)
    assert.ok(head.equals(rig.head.rotation))
    heroPose(rig, 2.4)
    assert.equal(rig.lids.visible, true)
    heroPose(rig, 2.8)
    assert.equal(rig.eyes.visible, true)
    assert.equal(rig.eyes.scale.y, 1)
    assert.equal(rig.lids.visible, false)
  } finally {
    dispose()
  }
})

test('eyewear keeps its Closet slot and only exposes unobstructed eyes', () => {
  for (const [face, visible] of [['specs', 2], ['eyePatch', 1], ['shades', 0], ['visor', 0]]) {
    const style = styleText({ face, hat: 'cap', top: 'tee', bottom: 'board' })
    const { rig, dispose } = buildIslander(islanderLook('kai', 'boy', style))
    try {
      const slots = new Set(rig.head.children.map(node => node.userData.slot))
      assert.ok(slots.has('face') && slots.has('hat'))
      const eyeVertices = rig.eyes.children[0]?.geometry.attributes.position
      const sides = new Set()
      for (let i = 0; i < (eyeVertices?.count ?? 0); i++) sides.add(Math.sign(eyeVertices.getX(i)))
      assert.equal(sides.size, visible)
      assert.equal(rig.lids.children.length, visible ? 1 : 0)
    } finally {
      dispose()
    }
  }
})
