'use client'

/**
 * @file components/island/RealEstateOffice.jsx
 * @description The real estate office on Hup Island: a little open-fronted office by the arrival
 * beach (terrain's OFFICE) with a red roof, a sign, a model house on the counter and a FOR SALE
 * board out front, and Realtor Rae behind the counter. Walk up to it and a button opens the island
 * real estate dialog (IslandMarket), the way Trader Pete's stall opens the trading post.
 *
 *   RealEstateOffice  the building and its agent, in the scene
 *   OfficeWatch       tells the page whether the walker is at the counter (in the Canvas)
 *   OfficeButton      the button that shows while you're there (over the Canvas)
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { HouseLineIcon } from '@phosphor-icons/react'
import { heightAt, OFFICE } from './terrain'
import { SIGN_DEPTH, PALETTE, outline, toon } from './toon'
import { Person } from './Walker'
import styles from './RealEstateOffice.module.scss'

/** How close (metres) to the office opens its button: the same reach as Trader Pete's stall. */
export const OFFICE_REACH = 4.5
export const REALTOR_NAME = 'Realtor Rae'

const WALL = '#fff6ea'
const TRIM = '#2f8f6b'
const ROOF = '#d9534f'

let shapes = null
const officeShapes = () => {
  shapes ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    post: new THREE.CylinderGeometry(0.08, 0.08, 1, 8),
    // Four sides turned square to the walls: a model house's roof
    roof: new THREE.ConeGeometry(0.38, 0.3, 4).rotateY(Math.PI / 4),
    plane: new THREE.PlaneGeometry(1, 1),
  }
  return shapes
}

/** A painted board: its words on a coloured ground, drawn once onto a canvas. */
function useSign(text, background, color) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = color
    context.font = '800 64px system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, canvas.width / 2, canvas.height / 2 + 4)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    return map
  }, [text, background, color])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

/** A solid part with its outline. */
function Part({ geometry, color, position, rotation, scale }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} material={toon(color)} castShadow receiveShadow />
      <mesh geometry={geometry} material={outline(color)} />
    </group>
  )
}

/** A sign's face, on the front of its board. */
function SignFace({ map, position, scale }) {
  const s = officeShapes()
  return (
    <mesh geometry={s.plane} position={position} scale={scale}>
      <meshBasicMaterial {...SIGN_DEPTH} map={map} toneMapped={false} />
    </mesh>
  )
}

/** The office and Realtor Rae behind its counter, facing where visitors arrive. */
export function RealEstateOffice() {
  const s = officeShapes()
  const turn = useRef(null)
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const y = useMemo(() => heightAt(OFFICE.x, OFFICE.z), [])
  const title = useSign('REAL ESTATE', TRIM, '#ffffff')
  const forSale = useSign('FOR SALE', '#ffffff', ROOF)
  useFrame(({ clock }) => {
    // Rae looks out for buyers
    if (turn.current) turn.current.rotation.y = Math.sin(clock.elapsedTime * 0.5 + 1.7) * 0.25
  })
  return (
    <group position={[OFFICE.x, y, OFFICE.z]} rotation-y={OFFICE.facing}>
      {/* Floor, back and side walls */}
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 0.09, 0.2]} scale={[4.4, 0.18, 3.2]} />
      <Part geometry={s.box} color={WALL} position={[0, 1.68, -1.25]} scale={[4.2, 3, 0.16]} />
      <Part geometry={s.box} color={WALL} position={[-2.02, 1.68, -0.3]} scale={[0.16, 3, 2]} />
      <Part geometry={s.box} color={WALL} position={[2.02, 1.68, -0.3]} scale={[0.16, 3, 2]} />
      {/* A window in the back wall, looking out to sea */}
      <Part geometry={s.box} color="#9ad8ec" position={[1.1, 2.1, -1.16]} scale={[1.1, 0.8, 0.04]} />
      {/* The counter, with a model house and a stack of listings on it */}
      <Part geometry={s.box} color={TRIM} position={[0, 0.7, 1]} scale={[3.2, 1.05, 0.6]} />
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 1.27, 1]} scale={[3.4, 0.08, 0.75]} />
      <Part geometry={s.box} color={WALL} position={[-0.9, 1.49, 1]} scale={[0.45, 0.36, 0.4]} />
      <Part geometry={s.roof} color={ROOF} position={[-0.9, 1.82, 1]} />
      <Part geometry={s.box} color="#ffffff" position={[0.85, 1.34, 1.05]} rotation={[0, 0.2, 0]} scale={[0.5, 0.06, 0.36]} />
      {/* A pitched red roof over it all */}
      <Part geometry={s.box} color={ROOF} position={[-1.15, 3.55, 0.2]} rotation={[0, 0, 0.35]} scale={[2.55, 0.14, 3.7]} />
      <Part geometry={s.box} color={ROOF} position={[1.15, 3.55, 0.2]} rotation={[0, 0, -0.35]} scale={[2.55, 0.14, 3.7]} />
      {/* Its sign, under the eaves at the front */}
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 3.05, 1.95]} scale={[2.9, 0.72, 0.1]} />
      <SignFace map={title} position={[0, 3.05, 2.01]} scale={[2.7, 0.6, 1]} />
      {/* A FOR SALE board out front */}
      <group position={[2.9, 0, 1.9]} rotation-y={-0.35}>
        <Part geometry={s.post} color={PALETTE.woodDark} position={[0, 0.85, 0]} scale={[1, 1.7, 1]} />
        <Part geometry={s.box} color="#ffffff" position={[0, 1.45, 0.06]} scale={[1.2, 0.36, 0.05]} />
        <SignFace map={forSale} position={[0, 1.45, 0.09]} scale={[1.16, 0.3, 1]} />
      </group>
      <group ref={turn} position={[0, 0.18, 0.2]}>
        <Person name={REALTOR_NAME} seed="realtor" gender="girl" body={body} stride={stride} objectName="realtor" />
      </group>
    </group>
  )
}

/** Tells the page whether the walker is within reach of the office; checked five times a second. */
export function OfficeWatch({ onOffice }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = Math.hypot(OFFICE.x - visitor.position.x, OFFICE.z - visitor.position.z) <= OFFICE_REACH
    if (here !== last.current.here) {
      last.current.here = here
      onOffice(here)
    }
  })
  return null
}

/** The button at the office's counter: opens island real estate. */
export function OfficeButton({ onOpen }) {
  return (
    <button type="button" className={styles.office} onClick={onOpen}>
      <HouseLineIcon size={20} weight="fill" aria-hidden="true" />
      Real estate with Rae
    </button>
  )
}
