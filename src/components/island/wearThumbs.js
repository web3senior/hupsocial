'use client'

/**
 * @file components/island/wearThumbs.js
 * @description Pictures of the Closet's items (config/islandWardrobe.js) for its cards: each item
 * on its own, as if laid out in a shop (a boat, the rowboat in its paint). It's built by the same figure builder as everyone on the
 * island (sized for your body) with the body hidden, so a change to how islanders or items are
 * drawn shows here too; a print, which has no piece of its own, is a swatch of its fabric. Drawn one at a time with a single offscreen renderer while the browser
 * is idle, kept for the visit as image URLs, so reopening the Closet costs nothing. The renderer is
 * let go once nothing has been asked for a while.
 */

import { useCallback, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { buildIslander, islanderLook, markSwatch, printSwatch } from './islanderFigure'
import { buildBoat } from './boatModel'

// --- Setup ---

const WIDTH = 240
const HEIGHT = 180
const IDLE_RELEASE_MS = 15000

// The model each item is built on before the body is hidden (so it takes the body's size)
const MODELS = {
  boy: 's=2;c=1;h=buzz;t=tee;b=board;o=5',
  girl: 's=1;c=2;h=bob;t=tank;b=shorts;o=5',
}

// How the camera sees each slot's item: `yaw` round from the front (+ toward the figure's left, the
// side a wrist item is worn on), `pitch` down onto it. It's framed to the item's own size
const SHOTS = {
  hat: { yaw: 0.55, pitch: 0.28 },
  face: { yaw: 0.45, pitch: 0.12 },
  neck: { yaw: 0.25, pitch: 0.45 },
  jacket: { yaw: 0.5, pitch: 0.12 },
  swim: { yaw: 0.25, pitch: 0.2 },
  tattoo: { yaw: 0, pitch: 0 },
  shoes: { yaw: 0.95, pitch: 0.35 },
  wrist: { yaw: 1.1, pitch: 0.8 },
  back: { yaw: Math.PI - 0.65, pitch: 0.18 },
  boat: { yaw: 1.05, pitch: 0.42 },
}
// How much of the picture the item fills
const FILL = 0.86

// --- State ---

/** Drawn pictures, by `${gender}|${item id}`. */
const pictures = new Map()
/** Who is waiting on each picture. */
const listeners = new Map()
/** Pictures still to draw, oldest ask first. */
const queue = []
let stage = null
let scheduled = false
let releaseTimer = 0

// --- Drawing ---

/** The renderer, scene and camera, made on first use. */
function getStage() {
  if (stage) return stage
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(WIDTH, HEIGHT, false)
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#ffffff', '#b8c4d6', 1.7))
  const sun = new THREE.DirectionalLight('#ffffff', 1.9)
  sun.position.set(2, 4, 3)
  scene.add(sun)
  const rim = new THREE.DirectionalLight('#cfe6ff', 1.6)
  scene.add(rim)
  const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.01, 20)
  stage = { renderer, scene, camera, sun, rim }
  return stage
}

/**
 * The item alone: built on the model, then everything that isn't its own piece hidden (each part
 * knows the wardrobe slot that built it). A print has no piece, so it's a swatch of the fabric.
 */
function pieceOf(item, gender) {
  if (item.look?.print) return printSwatch(item.look.print)
  // A tattoo on a patch of skin, rather than too small to see on an arm
  if (item.design) return markSwatch(item.design, item.colors.ink)
  // A boat on its own, oars shipped (its shapes and materials are shared, so nothing to let go)
  if (item.boat) {
    const { root, oars } = buildBoat(item.boat)
    oars.forEach((oar, i) => oar.rotation.set(0, (i ? -1 : 1) * 0.1, (i ? 1 : -1) * 0.12))
    return { mesh: root, dispose: () => {} }
  }
  const look = islanderLook('closet', gender, `${MODELS[gender]};${item.code}=${item.id}`, false)
  const figure = buildIslander(look)
  figure.root.traverse((node) => {
    // Merged meshes carry their slot; their ink outlines (children) go with them
    if (node.isMesh && !node.parent?.isMesh) node.visible = node.userData.slot === item.slot
  })
  return { mesh: figure.root, dispose: figure.dispose }
}

/** One item's picture, as an image URL. */
function draw(item, gender) {
  const { renderer, scene, camera, sun, rim } = getStage()
  const piece = pieceOf(item, gender)
  scene.add(piece.mesh)
  piece.mesh.updateMatrixWorld(true)
  // The item's bounds, from what shows; seen from inside (an open jacket's back), both faces draw
  const bounds = new THREE.Box3()
  const sides = []
  piece.mesh.traverseVisible((node) => {
    if (!node.isMesh) return
    if (!node.parent?.isMesh) bounds.expandByObject(node, true)
    sides.push([node.material, node.material.side])
    if (!node.material.isShaderMaterial) node.material.side = THREE.DoubleSide
  })
  const center = bounds.getCenter(new THREE.Vector3())
  const shot = SHOTS[item.slot] ?? SHOTS.jacket
  const direction = new THREE.Vector3(Math.sin(shot.yaw) * Math.cos(shot.pitch), Math.sin(shot.pitch), Math.cos(shot.yaw) * Math.cos(shot.pitch))
  // Start far enough for the bounding sphere, then close in until the box's corners fill the frame
  let distance = bounds.getBoundingSphere(new THREE.Sphere()).radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? bounds.max.x : bounds.min.x, k & 2 ? bounds.max.y : bounds.min.y, k & 4 ? bounds.max.z : bounds.min.z))
  for (let pass = 0; pass < 3; pass++) {
    camera.position.copy(center).addScaledVector(direction, distance)
    camera.near = distance / 20
    camera.far = distance * 4
    camera.updateProjectionMatrix()
    camera.lookAt(center)
    camera.updateMatrixWorld(true)
    const reach = Math.max(...corners.map((corner) => {
      const at = corner.clone().project(camera)
      return Math.max(Math.abs(at.x), Math.abs(at.y))
    }))
    distance *= reach / FILL
  }
  camera.position.copy(center).addScaledVector(direction, distance)
  camera.lookAt(center)
  // Lit from over the camera's shoulder, whichever side it's on
  sun.position.copy(camera.position).add(new THREE.Vector3(direction.z, 2, -direction.x).multiplyScalar(distance * 0.6))
  // And a cool rim from behind, so a dark item still stands off the card
  rim.position.copy(center).addScaledVector(direction, -distance).add(new THREE.Vector3(0, distance, 0))
  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL('image/png')
  // The shared materials go back as they were for the island
  for (const [material, side] of sides) material.side = side
  scene.remove(piece.mesh)
  piece.dispose()
  return url
}

/** Lets the renderer go once the queue has stood empty a while. */
function releaseLater() {
  window.clearTimeout(releaseTimer)
  releaseTimer = window.setTimeout(() => {
    if (!stage || queue.length) return
    stage.renderer.dispose()
    stage.renderer.forceContextLoss()
    stage = null
  }, IDLE_RELEASE_MS)
}

const idle = (callback) => (window.requestIdleCallback ? window.requestIdleCallback(callback, { timeout: 300 }) : window.setTimeout(callback, 16))

/** Draws the next waiting picture, then asks for another idle moment while any are left. */
function work() {
  scheduled = false
  const job = queue.shift()
  if (job) {
    try {
      pictures.set(job.key, draw(job.item, job.gender))
    } catch {
      // No WebGL here: the card keeps its colour dots
      pictures.set(job.key, '')
    }
    listeners.get(job.key)?.forEach((notify) => notify())
  }
  if (queue.length) schedule()
  else releaseLater()
}

function schedule() {
  if (scheduled) return
  scheduled = true
  idle(work)
}

/** Waits on a picture, asking for it to be drawn if it isn't yet; returns how to stop waiting. */
function watch(key, item, gender, notify) {
  if (!listeners.has(key)) listeners.set(key, new Set())
  listeners.get(key).add(notify)
  if (!pictures.has(key) && !queue.some((job) => job.key === key)) {
    queue.push({ key, item, gender })
    schedule()
  }
  return () => listeners.get(key)?.delete(notify)
}

// --- Hook ---

/**
 * An item's picture on a body ('boy' is Body 1, 'girl' Body 2): an image URL once drawn, '' if it
 * can't be, null while it waits. `code` is the item's slot key in the style text.
 * @param {{ id: string, slot: string }} item
 * @param {string} code
 * @param {'girl'|'boy'} gender
 * @returns {string|null}
 */
export function useWearThumb(item, code, gender) {
  const body = gender === 'girl' ? 'girl' : 'boy'
  const key = `${body}|${item.id}`
  const subscribe = useCallback((notify) => watch(key, { ...item, code }, body, notify), [key, item, code, body])
  return useSyncExternalStore(
    subscribe,
    () => pictures.get(key) ?? null,
    () => null,
  )
}
