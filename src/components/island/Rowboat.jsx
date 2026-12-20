'use client'

/**
 * @file components/island/Rowboat.jsx
 * @description The rowboat on the island: `RowboatModel` draws it (boatModel) under anyone rowing
 * (Person), in the boat they picked in the Closet, and tied up by the pier (`DockBoat`); its oars
 * sweep with the rower's stroke (`stride.current.phase`). `BoatButton` is the on-screen Row / Get out
 * button. Where a boat can go is boatWorld.js.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { AnchorSimpleIcon, LifebuoyIcon, SignOutIcon } from '@phosphor-icons/react'
import { DOCK, JET_DOCK } from './boatWorld'
import { buildBoat } from './boatModel'
import JetSki from './JetSki'
import styles from './Rowboat.module.scss'

// --- Settings ---

// How far an oar swings through a stroke (radians round its oarlock) and how far its blade dips
const SWEEP = [0.55, -0.45]
const DIP = [-0.3, -0.06]

/** How far through its pull a stroke is (0 reaching out, 1 pulled in), and whether the blade is in the water. */
export const strokeAt = (phase) => ({ pull: (1 - Math.cos(phase)) / 2, drive: Math.sin(phase) > 0 })

// --- The boat ---

/**
 * The rowboat (boatModel), its bow toward +z and its waterline at y 0, the rower's seat at the
 * middle. `boat` is a Closet boat's look, or the plain one. `stride` is the rower's (Person's): its
 * `phase` drives the oars; without one they rest level.
 */
export function RowboatModel({ boat = null, stride = null }) {
  const built = useMemo(() => buildBoat(boat), [boat])
  useFrame((_, delta) => {
    const phase = stride?.current.phase ?? 0
    // Resting (tied up, or drifting with no stroke): level, swung a little toward the bow
    const rowing = (stride?.current.row ?? 0) > 0.5 && stride?.current.rowing
    const { pull, drive } = strokeAt(phase)
    built.oars.forEach((oar, i) => {
      const side = i ? 1 : -1
      // Round the oarlock toward the bow (+) or stern (-), and the blade down into the water (-) or up
      const sweep = rowing ? SWEEP[0] + (SWEEP[1] - SWEEP[0]) * pull : 0.1
      const dip = rowing ? (drive ? DIP[0] : DIP[1]) : -0.12
      oar.rotation.y = -side * sweep
      oar.rotation.z = THREE.MathUtils.damp(oar.rotation.z, side * dip, 10, delta)
    })
  })
  return <primitive object={built.root} />
}

/** The rowboat tied up by the pier, bobbing, its oars shipped. Anyone near it can take one out. */
export function DockBoat() {
  return (
    <>
      <MooredVessel at={DOCK}><RowboatModel /></MooredVessel>
      <MooredVessel at={JET_DOCK}><JetSki /></MooredVessel>
    </>
  )
}

function MooredVessel({ at, children }) {
  const group = useRef(null)
  useFrame(({ clock }) => {
    if (!group.current) return
    const t = clock.elapsedTime
    group.current.position.y = Math.sin(t * 1.3) * 0.04
    group.current.rotation.set(Math.sin(t * 0.8) * 0.02, at.facing, Math.sin(t * 0.9) * 0.03)
  })
  return (
    <group position={[at.x, 0, at.z]}>
      <group ref={group}>
        {children}
      </group>
    </group>
  )
}

// --- The button ---

/**
 * Row / Get out / Jump in, by what the Walker says (`state`): 'dock' beside the tied-up boat,
 * 'land' rowing within reach of somewhere to step off, 'sea' rowing out at sea. E does the same.
 * @param {{ state: 'dock'|'jetdock'|'land'|'sea'|null, onPress: () => void }} props
 */
export function BoatButton({ state, onPress }) {
  // Press E, like the button, while it shows
  useEffect(() => {
    if (!state) return undefined
    const down = (event) => {
      if (event.code !== 'KeyE' || event.repeat || event.target.closest?.('input, textarea, [contenteditable]')) return
      onPress()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [state, onPress])
  if (!state) return null
  const Icon = state === 'dock' || state === 'jetdock' ? AnchorSimpleIcon : state === 'land' ? SignOutIcon : LifebuoyIcon
  return (
    <button type="button" className={styles.boat} onClick={onPress}>
      <Icon size={20} weight="fill" aria-hidden="true" />
      {state === 'jetdock' ? 'Ride jet ski' : state === 'dock' ? 'Row a boat' : state === 'land' ? 'Get out' : 'Jump in'}
      <kbd className={styles.boat__key}>E</kbd>
    </button>
  )
}
