'use client'

/**
 * @file components/intro/useTilt.js
 * @description Turns the hologram a little after the mouse, or after a finger moved sideways, and
 * back to rest afterwards. A finger moving up or down still scrolls the page.
 */

import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/hooks/useReducedMotion'

// The most it turns and leans, in degrees
const TURN = 16
const LEAN = 5
// A mouse this far from it, in pixels, turns and leans it all the way
const FAR = { x: 280, y: 130 }
const DEGREES_PER_PIXEL = 0.24
// How eagerly it follows: higher is quicker
const PACE = 8
const REST = { turn: 0, lean: 0 }

const within = (value, most) => Math.min(most, Math.max(-most, value))

/**
 * @returns {{ camera: Object, turning: Object, hands: Object }} Refs for what leans and, inside it,
 *   what turns. `hands` are the handlers for the area a hand moves over.
 */
export const useTilt = () => {
  const camera = useRef(null)
  const turning = useRef(null)
  const motion = useRef({ at: { ...REST }, goal: REST, frame: 0, last: 0, press: null })
  const still = useReducedMotion()

  useEffect(() => {
    const moving = motion.current
    return () => cancelAnimationFrame(moving.frame)
  }, [])

  const follow = (now) => {
    // The page can be left while it is still turning
    if (!turning.current) return
    const moving = motion.current
    const share = 1 - Math.exp((-Math.min(50, now - moving.last) / 1000) * PACE)
    moving.last = now
    let away = 0
    for (const way of ['turn', 'lean']) {
      const left = moving.goal[way] - moving.at[way]
      moving.at[way] += left * share
      away = Math.max(away, Math.abs(left))
    }
    // Not as custom properties: every part of the scene would be worked out again for each
    camera.current.style.transform = `rotateX(${moving.at.lean.toFixed(2)}deg)`
    turning.current.style.transform = `rotateY(${moving.at.turn.toFixed(2)}deg)`
    moving.frame = away > 0.03 ? requestAnimationFrame(follow) : 0
  }

  const aim = (goal) => {
    const moving = motion.current
    moving.goal = still ? REST : goal
    if (moving.frame) return
    moving.last = performance.now()
    moving.frame = requestAnimationFrame(follow)
  }

  const rest = () => {
    motion.current.press = null
    aim(REST)
  }

  const hands = {
    onPointerDown: (event) => {
      if (event.pointerType === 'touch') motion.current.press = event.clientX
    },
    onPointerMove: (event) => {
      const { press } = motion.current
      if (event.pointerType === 'touch') {
        if (press !== null) aim({ turn: within((event.clientX - press) * DEGREES_PER_PIXEL, TURN * 1.5), lean: 0 })
        return
      }
      // The camera has no size: it is the point the hologram stands on
      const { left, top } = camera.current.getBoundingClientRect()
      aim({
        turn: within((event.clientX - left) / FAR.x, 1) * TURN,
        lean: within((event.clientY - top) / FAR.y, 1) * -LEAN,
      })
    },
    onPointerUp: (event) => event.pointerType === 'touch' && rest(),
    // The browser took the finger over to scroll the page
    onPointerCancel: rest,
    onPointerLeave: rest,
  }

  return { camera, turning, hands }
}
