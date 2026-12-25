'use client'

import { useEffect, useRef } from 'react'

const DOTS = 260
const TURN = Math.PI * 2
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
// The ball leans toward the reader, so its rings read as round rather than as flat rows
const LEAN = 0.35
const LEAN_SIN = Math.sin(LEAN)
const LEAN_COS = Math.cos(LEAN)
// Drawn back to front in a few layers with one fill each, so it can run all day
const LAYERS = 6
// The rest between frames. Idle changes so slowly that fewer look the same, and it is the mood that lasts
const REST_MS = 16
const IDLE_REST_MS = 40
const MAX_PIXEL_RATIO = 3
// One breath of the idle ball, and how much of its light and size it loses at the bottom of it
const BREATH_SECONDS = 6
const BREATH_DIM = 0.4
const BREATH_SHRINK = 0.04
// Swept corner to corner across the ball; whoever renders it sets them for each theme
const COLOURS = ['--dots-1', '--dots-2', '--dots-3']

// Spread evenly over the surface of a ball of radius 1
const POINTS = Array.from({ length: DOTS }, (_, index) => {
  const y = 1 - (2 * (index + 0.5)) / DOTS
  const ring = Math.sqrt(1 - y * y)
  return [ring * Math.cos(index * GOLDEN_ANGLE), y, ring * Math.sin(index * GOLDEN_ANGLE)]
})

// spin: turns a second. size: share of the canvas. ripple: how far the waves lift the dots. pace: waves a second.
// calm: how much it breathes. Idle only breathes, because a ball that never stops turning tires the eyes
const MOODS = {
  idle: { spin: 0, size: 0.8, ripple: 0, pace: 0.2, calm: 1 },
  listening: { spin: 0.1, size: 0.88, ripple: 0.04, pace: 0.8, calm: 0 },
  thinking: { spin: 0.45, size: 0.7, ripple: 0.03, pace: 1, calm: 0 },
  speaking: { spin: 0.1, size: 0.82, ripple: 0.08, pace: 1.4, calm: 0 },
}

const mountSphere = (canvas, isStill) => {
  const context = canvas.getContext('2d')
  const motion = { ...MOODS.idle }
  let mood = MOODS.idle
  let pixelRatio = 0
  let turn = 0
  let wave = 0
  let breath = 0
  let beat = 0
  let drawnAt = 0
  let timer = 0
  let frame = 0
  // Reused for every frame: x, y and size of each dot in the layer, one after another
  const layers = Array.from({ length: LAYERS }, () => [])

  const draw = () => {
    const middle = canvas.width / 2
    // 0 with the lungs full, 1 when empty
    const exhaled = (motion.calm * (1 - Math.cos(breath))) / 2
    const light = 1 - BREATH_DIM * exhaled
    const radius = middle * motion.size * (1 + beat * 0.1) * (1 - BREATH_SHRINK * exhaled)
    const sin = Math.sin(turn)
    const cos = Math.cos(turn)
    for (const dots of layers) dots.length = 0

    for (const [x, y, z] of POINTS) {
      const across = x * cos + z * sin
      const toward = z * cos - x * sin
      const down = y * LEAN_COS - toward * LEAN_SIN
      // 0 at the back of the ball, 1 at the front
      const near = (toward * LEAN_COS + y * LEAN_SIN + 1) / 2
      const reach = radius * (0.92 + near * 0.12) * (1 + motion.ripple * Math.sin(y * 6 - wave))
      const dot = canvas.width * (0.006 + 0.014 * near * near)
      layers[Math.min(LAYERS - 1, Math.floor(near * LAYERS))].push(middle + across * reach, middle + down * reach, dot)
    }

    context.clearRect(0, 0, canvas.width, canvas.height)
    layers.forEach((dots, index) => {
      context.globalAlpha = light * (0.25 + (0.75 * index) / (LAYERS - 1))
      context.beginPath()
      for (let i = 0; i < dots.length; i += 3) {
        context.moveTo(dots[i] + dots[i + 2], dots[i + 1])
        context.arc(dots[i], dots[i + 1], dots[i + 2], 0, TURN)
      }
      context.fill()
    })
  }

  // Resizing a canvas clears it and its fill, so both are set together
  const fit = () => {
    pixelRatio = window.devicePixelRatio
    const edge = Math.round(canvas.clientWidth * Math.min(pixelRatio, MAX_PIXEL_RATIO))
    canvas.width = edge
    canvas.height = edge
    const style = getComputedStyle(canvas)
    const sweep = context.createLinearGradient(0, 0, edge, edge)
    COLOURS.forEach((name, index) => sweep.addColorStop(index / (COLOURS.length - 1), style.getPropertyValue(name).trim()))
    context.fillStyle = sweep
    draw()
  }

  // A timer between frames instead of one animation frame after another, which alone keeps a 120 Hz phone awake
  const rest = () => {
    timer = setTimeout(
      () => {
        frame = requestAnimationFrame(tick)
      },
      mood === MOODS.idle ? IDLE_REST_MS : REST_MS,
    )
  }

  const tick = (now) => {
    // Capped, so coming back to the tab doesn't make it jump
    const seconds = Math.min(now - drawnAt, 100) / 1000
    drawnAt = now
    if (window.devicePixelRatio !== pixelRatio) fit()
    for (const key of Object.keys(motion)) motion[key] += (mood[key] - motion[key]) * Math.min(1, seconds * 5)
    turn += motion.spin * seconds * TURN
    wave += motion.pace * seconds * TURN
    breath += (seconds / BREATH_SECONDS) * TURN
    beat *= Math.exp(-seconds * 5)
    draw()
    rest()
  }

  fit()
  const themes = new MutationObserver(fit)
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  if (!isStill) rest()

  return {
    setMood: (name) => {
      mood = MOODS[name]
      if (!isStill) return
      // Without motion the size alone tells the moods apart
      Object.assign(motion, mood)
      draw()
    },
    kick: () => {
      beat = 1
    },
    unmount: () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      themes.disconnect()
    },
  }
}

/**
 * A ball of dots that shows what the voice assistant is doing by how it moves. It breathes until it is used.
 * @param {Object} props
 * @param {'idle'|'listening'|'thinking'|'speaking'} props.mood
 * @param {string} [props.beat] The ball swells each time this changes: the words heard so far.
 * @param {boolean} [props.isStill] One still picture instead of an animation.
 * @param {string} [props.className]
 */
export default function DotSphere({ mood, beat = '', isStill = false, className }) {
  const canvasRef = useRef(null)
  const sphereRef = useRef(null)

  useEffect(() => {
    const sphere = mountSphere(canvasRef.current, isStill)
    sphereRef.current = sphere
    return sphere.unmount
  }, [isStill])

  useEffect(() => sphereRef.current.setMood(mood), [mood, isStill])

  useEffect(() => {
    if (beat) sphereRef.current.kick()
  }, [beat])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
