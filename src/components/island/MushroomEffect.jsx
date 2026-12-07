'use client'

/**
 * @file components/island/MushroomEffect.jsx
 * @description What a magic mushroom looks like once eaten (mushroomWorld's effects), and the way to
 * eat one.
 *
 *   EffectShow     over a figure while an effect lasts: its emoji circling the head (fast and dizzy
 *                  for Dizzy) and, for the glowing ones, a soft aura round the body; both follow
 *                  the figure's size (Person's `sizeRef`) and fade out as the effect ends
 *   MushroomWatch  tells the page which patch the walker stands at, if any (in the Canvas)
 *   MushroomHud    the Eat button at a patch, "regrows in…" at one you ate bare, and while an effect
 *                  lasts a pill saying what it is and how long it has left (over the Canvas)
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { findMushroomEffect, patchAt } from './mushroomWorld'
import styles from './MushroomEffect.module.scss'

// --- In the scene ---

/** An emoji drawn once to a canvas, as a texture. */
function emojiTexture(emoji) {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')
  context.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(emoji, 64, 72)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** A white glow fading out from the middle: tinted by its material, for an aura. */
function glowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,255,255,0.85)')
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.35)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}

// The emoji circles the head this far out, this high over the feet (at full size)
const ORBIT = 0.45
const ORBIT_Y = 2.35
// How long the show fades out at the end, in seconds
const FADE = 1

/**
 * The show over someone under a mushroom: `effect` ({ e, at, until }) as presence has it, `sizeRef`
 * the figure's size right now (Person eases it in and out).
 */
export function EffectShow({ effect, sizeRef }) {
  const info = findMushroomEffect(effect.e)
  const badge = useRef(null)
  const aura = useRef(null)
  const emoji = useMemo(() => emojiTexture(info?.emoji ?? '🍄'), [info])
  const glow = useMemo(() => (info?.aura ? glowTexture() : null), [info])
  useEffect(() => () => emoji.dispose(), [emoji])
  useEffect(() => () => glow?.dispose(), [glow])
  const tint = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const now = Date.now()
    const t = (now - effect.at) / 1000
    const left = (effect.until - now) / 1000
    const fade = Math.max(0, Math.min(1, t * 3, left / FADE))
    const size = sizeRef.current ?? 1
    if (badge.current) {
      const turn = t * (info?.wobble ? 5 : 1.4)
      badge.current.position.set(Math.cos(turn) * ORBIT * size, ORBIT_Y * size + Math.sin(t * 2.2) * 0.05, Math.sin(turn) * ORBIT * size)
      badge.current.scale.setScalar(0.34 * Math.max(0.7, size))
      badge.current.material.opacity = fade
    }
    if (aura.current) {
      if (info.aura === 'rainbow') tint.setHSL((t * 0.25) % 1, 0.9, 0.6)
      else tint.set(info.aura)
      aura.current.material.color.copy(tint)
      aura.current.position.y = 1 * size
      aura.current.scale.setScalar(2.4 * size * (0.94 + 0.06 * Math.sin(t * 3)))
      aura.current.material.opacity = fade * 0.75
    }
  })
  if (!info) return null
  return (
    <>
      <sprite ref={badge} position-y={ORBIT_Y} renderOrder={12}>
        <spriteMaterial map={emoji} depthTest={false} transparent opacity={0} />
      </sprite>
      {glow && (
        <sprite ref={aura} position-y={1} renderOrder={3}>
          <spriteMaterial map={glow} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
        </sprite>
      )}
    </>
  )
}

/** Tells the page which mushroom patch the walker stands at (its index, -1 for none), when that changes. */
export function MushroomWatch({ onNear }) {
  const last = useRef({ at: 0, patch: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const patch = patchAt(visitor.position.x, visitor.position.z)
    if (patch !== last.current.patch) {
      last.current.patch = patch
      onNear(patch)
    }
  })
  return null
}

// --- Over the scene ---

/**
 * @param {object} props
 * @param {number} props.near the patch you stand at, -1 for none
 * @param {{ e: string, at: number, until: number } | null} props.effect the mushroom you're under
 * @param {Map<number, number>} props.bare patches you ate bare → when each regrows (ms)
 * @param {() => void} props.onEat eats from the patch you stand at
 */
export function MushroomHud({ near, effect, bare, onEat }) {
  const info = effect ? findMushroomEffect(effect.e) : null
  const regrows = near >= 0 ? (bare.get(near) ?? 0) : 0
  // A clock for the countdowns, ticking only while one is showing
  const [now, setNow] = useState(() => Date.now())
  const counting = Boolean(info) || regrows > 0
  useEffect(() => {
    if (!counting) return
    // Read the clock at once too: it stood still while nothing was counting
    const first = window.setTimeout(() => setNow(Date.now()), 0)
    const tick = window.setInterval(() => setNow(Date.now()), 500)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(tick)
    }
  }, [counting, effect, regrows])

  if (info && effect.until > now) {
    return (
      <p className={clsx(styles.shroom, styles['shroom--pill'], styles[`shroom--${info.kind}`])} role="status">
        <span aria-hidden="true">{info.emoji}</span>
        {info.name}
        <span className={styles.shroom__time}>{Math.ceil((effect.until - now) / 1000)}s</span>
      </p>
    )
  }
  if (near < 0) return null
  if (regrows > now) {
    return (
      <p className={clsx(styles.shroom, styles['shroom--bare'])} role="status">
        <span aria-hidden="true">🍄</span>
        Regrows in {Math.ceil((regrows - now) / 60_000)} min
      </p>
    )
  }
  return (
    <button type="button" className={styles.shroom} onClick={onEat}>
      <span aria-hidden="true">🍄</span>
      Eat a mushroom
    </button>
  )
}
