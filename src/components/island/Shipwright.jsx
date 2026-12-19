'use client'

/**
 * @file components/island/Shipwright.jsx
 * @description The boatyard by the pier (terrain BOATYARD): Sam the boatwright hammering at an
 * upturned rowboat on two trestles, a paint pot and a spare oar on the sand, and a board saying
 * whose yard it is. Within reach of Sam, `ShipwrightButton` opens his boat shop (the Closet's
 * Boats). `ShipwrightWatch` tells IslandWorld when you're there. Sam is only animated when near.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SailboatIcon } from '@phosphor-icons/react'
import { buildIslander, islanderLook } from './islanderFigure'
import { buildBoat, RIM } from './boatModel'
import { poseIslander } from './islanderMotion'
import { BOATYARD, BOATYARD_REACH, heightAt } from './terrain'
import { SIGN_DEPTH, outline, PALETTE, toon } from './toon'
import styles from './Rowboat.module.scss'

// --- Settings ---

// Sam: a sun-browned boatwright in a bandana and an old tee
const SAM_STYLE = 's=4;c=0;h=buzz;t=tee;b=board;o=2;a=bandana'
// The trestles' height (the upturned boat's rim rests on them), and where they stand along the boat
const TRESTLE = 0.72
const TRESTLES = [-0.75, 0.75]
// The hammer: one blow this often (s), raised slowly and brought down fast
const BLOW = 0.9
// Beyond this from the camera Sam is too small to animate
const FAR = 60
// The boat being mended: faded paint, a bright new plank
const OLD_BOAT = { paint: '#9fb8c8', stripe: '#e9e2d2', rim: '#7a5a3a', wood: '#b88a5a' }

// --- Shapes ---

let shapes = null
const yardShapes = () => {
  if (shapes) return shapes
  shapes = {
    box: new THREE.BoxGeometry(1, 1, 1),
    pot: new THREE.CylinderGeometry(0.12, 0.12, 0.2, 14),
    handle: new THREE.CylinderGeometry(0.016, 0.02, 0.3, 6),
    sign: new THREE.PlaneGeometry(1.1, 0.42),
  }
  return shapes
}

/** A mesh with its ink outline. */
function Part({ geometry, color, ...props }) {
  return (
    <group {...props}>
      <mesh geometry={geometry} material={toon(color)} castShadow />
      <mesh geometry={geometry} material={outline(color)} />
    </group>
  )
}

/** The yard's name board, drawn once. */
let signMaterial = null
const signFace = () => {
  if (signMaterial) return signMaterial
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const context = canvas.getContext('2d')
  context.fillStyle = '#e9c98f'
  context.fillRect(0, 0, 256, 96)
  context.fillStyle = '#5a3a1e'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = 'bold 34px system-ui, sans-serif'
  context.fillText('Sam’s Boats', 128, 50)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  signMaterial = new THREE.MeshToonMaterial({ ...SIGN_DEPTH, map, side: THREE.DoubleSide })
  return signMaterial
}

// --- Sam ---

/** Sam's blow, over his standing pose: the right arm up slow over most of the beat, then down onto the plank. */
function hammering({ arms, torso, head }, time) {
  const beat = (time % BLOW) / BLOW
  const raise = beat < 0.75 ? Math.sin((beat / 0.75) * (Math.PI / 2)) : 1 - (beat - 0.75) / 0.25
  const [hand, steady] = arms
  hand.arm.rotation.x = -0.55 - 0.85 * raise
  hand.arm.rotation.z = -0.15
  hand.elbow.rotation.x = -1.25 + 0.35 * raise
  // The other hand steadies the plank
  steady.arm.rotation.x = -0.75
  steady.elbow.rotation.x = -0.8
  torso.rotation.x = 0.28
  head.rotation.x = 0.35
}

/** Sam, hammering at the hull: the hammer in his right hand, his eyes on the work. */
function Sam() {
  const figure = useMemo(() => buildIslander(islanderLook('sam-boatwright', 'boy', SAM_STYLE)), [])
  // The hammer in his fist: a handle down from the grip and the head across its end
  const hammer = useMemo(() => {
    const s = yardShapes()
    const group = new THREE.Group()
    const handle = new THREE.Mesh(s.handle, toon('#8a5a30'))
    handle.position.y = -0.08
    const head = new THREE.Mesh(s.box, toon('#5a5f6a'))
    head.scale.set(0.05, 0.05, 0.14)
    head.position.set(0, -0.22, 0.03)
    group.add(handle, head)
    // Out of the fist toward the work
    group.rotation.x = Math.PI / 2
    group.position.set(0, -0.06, 0.02)
    return group
  }, [])
  useEffect(() => {
    const hand = figure.rig.arms[0].hand
    hand.add(hammer)
    return () => {
      hand.remove(hammer)
      figure.dispose()
    }
  }, [figure, hammer])
  const ground = heightAt(BOATYARD.sam.x, BOATYARD.sam.z)
  useFrame(({ clock, camera }, delta) => {
    if (camera.position.distanceTo(figure.root.getWorldPosition(new THREE.Vector3())) > FAR) return
    const time = clock.elapsedTime
    poseIslander(figure, { phase: 0, amount: 0, swim: 0, time, delta, act: null, t: Infinity, w: 0, doze: 0 })
    hammering(figure.rig, time)
  })
  return (
    <group position={[BOATYARD.sam.x, ground, BOATYARD.sam.z]} rotation-y={BOATYARD.sam.facing}>
      <primitive object={figure.root} />
    </group>
  )
}

// --- The yard ---

/** The boatyard: the upturned boat on its trestles, Sam at work, a paint pot, a spare oar and the board. */
export default function Shipwright() {
  const boat = useMemo(() => {
    const built = buildBoat(OLD_BOAT)
    built.oars.forEach((oar) => (oar.visible = false))
    return built.root
  }, [])
  const s = yardShapes()
  const ground = heightAt(BOATYARD.x, BOATYARD.z)
  return (
    <group>
      <group position={[BOATYARD.x, ground, BOATYARD.z]} rotation-y={BOATYARD.facing}>
        {/* Upside down, its rim resting on the trestles */}
        <group position-y={TRESTLE + RIM} rotation-z={Math.PI}>
          <primitive object={boat} />
        </group>
        {TRESTLES.map((z) => (
          <group key={z} position-z={z}>
            <Part geometry={s.box} color={PALETTE.woodDark} position={[0, TRESTLE - 0.04, 0]} scale={[1.5, 0.08, 0.1]} />
            {[-1, 1].map((side) =>
              [-1, 1].map((end) => <Part key={`${side}${end}`} geometry={s.box} color={PALETTE.woodDark} position={[side * 0.6, TRESTLE / 2 - 0.04, end * 0.1]} rotation={[end * 0.18, 0, side * 0.12]} scale={[0.06, TRESTLE, 0.06]} />),
            )}
          </group>
        ))}
        {/* A pot of fresh paint and a spare oar on the sand, seaward of the boat */}
        <Part geometry={s.pot} color="#3f8fd1" position={[-1.1, 0.1, 0.5]} />
        <Part geometry={s.box} color="#d9a66a" position={[-1.05, 0.03, -0.6]} rotation={[0, 0.4, 0]} scale={[0.06, 0.05, 1.9]} />
        {/* The board: on a post at the yard's landward corner */}
        <group position={[1.6, 0, 1.4]} rotation-y={Math.PI / 2}>
          <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 0.7, 0]} scale={[0.08, 1.4, 0.08]} />
          <mesh geometry={s.sign} material={signFace()} position={[0, 1.25, 0.05]} />
        </group>
      </group>
      <Sam />
    </group>
  )
}

// --- Reach ---

/** Says (through `onYard`) whether the visitor is within reach of Sam, a few times a second. */
export function ShipwrightWatch({ onYard }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = Math.hypot(BOATYARD.sam.x - visitor.position.x, BOATYARD.sam.z - visitor.position.z) <= BOATYARD_REACH
    if (here !== last.current.here) {
      last.current.here = here
      onYard(here)
    }
  })
  return null
}

/** The button at the boatyard: opens Sam's boats (the Closet's Boats). */
export function ShipwrightButton({ onOpen }) {
  return (
    <button type="button" className={styles.boat} onClick={onOpen}>
      <SailboatIcon size={20} weight="fill" aria-hidden="true" />
      Boats with Sam
    </button>
  )
}
