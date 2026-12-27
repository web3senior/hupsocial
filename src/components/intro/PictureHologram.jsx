'use client'

/**
 * @file components/intro/PictureHologram.jsx
 * @description A person's own picture as a small hologram: on a pane of light that stands on a stone.
 * It is plain CSS, so it costs a page next to nothing, and it only moves while it talks or a hand
 * turns it (useTilt.js). The picture itself is never changed: its mouth does not move. A Universal
 * Profile has the UP! mark standing on the stone, in front of the picture.
 */

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import UPlogo from '@/../public/up.png'
import styles from './PictureHologram.module.scss'

// The heights of the bars on each side, and how much later each one hears the voice
const BARS = [1, 0.72, 0.5, 0.3]
const BAR_DELAY = 0.06
const SHORTEST = 0.08
// The large light goes up and down slowly: quicker would be flashing
const RISE = 7
const FALL = 2.6
// How bright each part of it is in silence, and how much the loudest voice adds
const LIGHTS = { spill: [0, 0.75], halo: [0.2, 0.45], beam: [0.55, 0.45] }

const SIDES = ['left', 'right', 'front']
const BLOCKS = ['cap', 'foot']

/**
 * @param {Object} props
 * @param {Object} props.camera What leans after a hand, a ref from useTilt.
 * @param {Object} props.turning What turns after it.
 * @param {string} props.picture
 * @param {string} props.alt
 * @param {'stone' | 'night' | 'gold'} [props.base]
 * @param {boolean} [props.universal] It is a Universal Profile.
 * @param {boolean} props.talking
 * @param {() => { levelAt: (ago?: number) => number }} props.read How loud the voice is (useIntro.js).
 * @param {() => void} [props.onPictureError]
 */
export default function PictureHologram({ camera, turning, picture, alt, base = 'stone', universal = false, talking, read, onPictureError, onClick }) {
  const scene = useRef(null)
  const lights = useRef({})
  const waves = useRef({})
  const still = useReducedMotion()

  useEffect(() => {
    if (!talking) return undefined
    const shining = Object.entries(lights.current)
    const bars = Object.values(waves.current).map((wave) => [...wave.children])
    let glow = 0
    let last = performance.now()
    let frame = 0

    const draw = (now) => {
      const { levelAt } = read()
      const level = levelAt()
      glow += (level - glow) * (1 - Math.exp((-(now - last) / 1000) * (level > glow ? RISE : FALL)))
      last = now
      shining.forEach(([part, node]) => {
        const [least, most] = LIGHTS[part]
        node.style.opacity = (least + most * glow).toFixed(3)
      })
      if (!still) {
        BARS.forEach((height, index) => {
          const tall = SHORTEST + (1 - SHORTEST) * height * levelAt(index * BAR_DELAY)
          bars.forEach((side) => {
            side[index].style.scale = `1 ${tall.toFixed(3)}`
          })
        })
      }
      frame = requestAnimationFrame(draw)
    }
    // Scrolled away it may go on talking, but there is nobody to draw it for
    const sight = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame)
      if (!entries.at(-1).isIntersecting) return
      last = performance.now()
      frame = requestAnimationFrame(draw)
    })
    sight.observe(scene.current)

    return () => {
      sight.disconnect()
      cancelAnimationFrame(frame)
      shining.forEach(([, node]) => node.style.removeProperty('opacity'))
      bars.flat().forEach((bar) => bar.style.removeProperty('scale'))
    }
  }, [talking, read, still])

  return (
    <div ref={scene} className={clsx(styles.hologram, styles[`hologram--${base}`], talking && styles['hologram--talking'])} onClick={onClick}>
      <div ref={camera} className={styles.hologram__camera}>
        <div ref={turning} className={styles.hologram__turning}>
          <span className={styles.hologram__shadow} />
          {BLOCKS.map((block) => (
            <div key={block} className={clsx(styles.hologram__block, styles[`hologram__block--${block}`])}>
              {SIDES.map((side) => (
                <span key={side} className={clsx(styles.hologram__side, styles[`hologram__side--${side}`])} />
              ))}
            </div>
          ))}
          <span className={styles.hologram__top}>
            <span className={styles.hologram__plate} />
          </span>

          {Object.keys(LIGHTS).map((part) => (
            <span
              key={part}
              ref={(node) => {
                lights.current[part] = node
              }}
              className={styles[`hologram__${part}`]}
            />
          ))}

          <div className={styles.hologram__pane}>
            <span className={styles.hologram__back} />
            <span className={clsx(styles.hologram__edge, styles['hologram__edge--left'])} />
            <span className={clsx(styles.hologram__edge, styles['hologram__edge--right'])} />
            <span className={clsx(styles.hologram__edge, styles['hologram__edge--top'])} />
            <div className={styles.hologram__front}>
              <img className={styles.hologram__picture} src={picture} alt={alt} draggable={false} onError={onPictureError} />
              <span className={styles.hologram__lines} />
              <span className={styles.hologram__sweep} />
            </div>
            {['left', 'right'].map((side) => (
              <div
                key={side}
                ref={(node) => {
                  waves.current[side] = node
                }}
                className={clsx(styles.hologram__wave, styles[`hologram__wave--${side}`])}
              >
                {BARS.map((height) => (
                  <span key={height} className={styles.hologram__bar} />
                ))}
              </div>
            ))}
          </div>

          {universal && <img className={styles.hologram__mark} src={UPlogo.src} alt="Universal Profile" draggable={false} />}
        </div>
      </div>
    </div>
  )
}
