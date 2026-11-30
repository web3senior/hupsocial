/**
 * @file lib/globeStills.js
 * @description Pictures of globes for grids. A browser only allows a handful of live WebGL
 * canvases at once, so a gallery can't spin a globe per card; instead one hidden renderer,
 * shared by every card, builds each globe in turn, takes its still, and throws the scene
 * away. Requests queue up one at a time with a pause between them so scrolling stays smooth,
 * and finished pictures are kept (most recent first) so scrolling back is instant.
 */

import { loadGlobeFont } from '@/lib/globeFont'

const STILL_SIZE = 360
const CACHE_LIMIT = 240

const cache = new Map()
const queue = []
let busy = false
let renderer = null
let scenePromise = null

const remember = (key, url) => {
  cache.delete(key)
  cache.set(key, url)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

const getRenderer = async () => {
  if (!scenePromise) scenePromise = Promise.all([import('three'), import('@/lib/globeScene')])
  const [THREE, sceneModule] = await scenePromise
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(1)
  }
  return { renderer, createGlobeScene: sceneModule.createGlobeScene }
}

const yieldToBrowser = () => new Promise((resolve) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 120 })
  else setTimeout(resolve, 16)
})

const drain = async () => {
  if (busy) return
  busy = true
  try {
    while (queue.length) {
      const job = queue.shift()
      if (job.signal?.aborted) {
        job.reject(new DOMException('Aborted', 'AbortError'))
        continue
      }
      const { key } = job
      if (cache.has(key)) {
        job.resolve(cache.get(key))
        continue
      }
      try {
        const [{ renderer: shared, createGlobeScene }, writingFont] = await Promise.all([getRenderer(), loadGlobeFont()])
        const scene = createGlobeScene(shared.domElement, job.globe, { renderer: shared, interactive: false, writingFont })
        const url = scene.snapshot({ size: STILL_SIZE, type: 'image/webp', quality: 0.86 })
        scene.dispose()
        remember(key, url)
        job.resolve(url)
      } catch (error) {
        job.reject(error)
      }
      await yieldToBrowser()
    }
  } finally {
    busy = false
  }
}

/** The cache key for a rolled globe: its seed, so a reveal (a new seed) gets a new picture. */
const stillKey = (globe) => globe.seed

/**
 * A still of a rolled globe, as a data URL. Abort the signal when the card that asked leaves
 * the screen, and the job is dropped if it hasn't started yet.
 * @param {ReturnType<import('@/lib/globeSeed').rollGlobe>} globe
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<string>}
 */
export function requestGlobeStill(globe, { signal } = {}) {
  const key = stillKey(globe)
  if (cache.has(key)) return Promise.resolve(cache.get(key))
  return new Promise((resolve, reject) => {
    queue.push({ key, globe, signal, resolve, reject })
    drain()
  })
}

/** A still already rendered this session, or null. */
export const cachedGlobeStill = (globe) => cache.get(stillKey(globe)) ?? null
