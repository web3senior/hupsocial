'use client'

/**
 * @file components/island/PetShop.jsx
 * @description Penny's pet shop up the beach past the real estate office (terrain's PET_SHOP): a
 * little shop with a striped awning, shelves of dog food and a sign, Penny behind the counter, a pen
 * of puppies from the shop playing beside it and a kennel on show. Walk up to the counter and a
 * button opens the shop (PetShopPanel); a tap on a puppy opens it on that breed.
 *
 *   PetShop          the shop, Penny and the puppies, in the scene
 *   PetShopWatch     tells the page whether the walker is at the counter (in the Canvas)
 *   PetShopButton    the button that shows while you're there (over the Canvas)
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PawPrintIcon } from '@phosphor-icons/react'
import { PET_BREEDS, isSeal, findBreed } from '@/config/islandPets'
import { Model, PetBody, posePet } from './Pets'
import { kennelModel, petParts } from './petFigure'
import { PET_SHOP, PET_SHOP_COUNTER, PET_SHOP_REACH, PET_SHOP_SPOTS, heightAt } from './terrain'
import { SIGN_DEPTH, PALETTE, outline, toon } from './toon'
import { Person } from './Walker'
import styles from './PetShop.module.scss'

export const PET_SHOP_KEEPER = 'Penny'

const WALL = '#fff3f6'
const TRIM = '#e0608f'
const ROOF = '#7cc6d9'
const STRIPES = ['#ff8fb1', '#ffffff']
// Beyond this from the camera the puppies are too small to animate
const FAR = 70
// How long each puppy holds what it's doing before the next thing, in seconds
const BEAT = 4.5
// What the puppies in the pen get up to, in turn
const PEN_ACTS = ['sit', 'sniff', 'lie', 'listen', 'roll', 'stand', 'beg', 'sleep', 'spin', 'bark']

let shapes = null
const shopShapes = () => {
  shapes ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    post: new THREE.CylinderGeometry(0.06, 0.06, 1, 8),
    bowl: new THREE.CylinderGeometry(0.16, 0.12, 0.09, 14),
    plane: new THREE.PlaneGeometry(1, 1),
  }
  return shapes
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

/** The shop's sign: its name and a paw on a pink board, drawn once. */
function useSign() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = TRIM
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#ffffff'
    context.font = '800 58px system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('PENNY’S PETS', canvas.width / 2 + 28, canvas.height / 2 + 4)
    context.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    context.fillText('🐾', 58, canvas.height / 2 + 6)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    return map
  }, [])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

/**
 * The pen's three: the seal always in the middle, and two dog breeds either side that change each
 * UTC day, the same for everyone.
 */
const pensBreeds = () => {
  const day = Math.floor(Date.now() / 86_400_000)
  const dogs = PET_BREEDS.filter((breed) => !isSeal(breed))
  const picks = []
  for (let i = 0; picks.length < 2 && i < dogs.length * 2; i++) {
    const breed = dogs[(day * 7 + i * 5) % dogs.length]
    if (!picks.includes(breed)) picks.push(breed)
  }
  const seal = PET_BREEDS.find(isSeal)
  return seal ? [picks[0], seal, picks[1]] : picks
}

/** One puppy in the pen, playing on its own: sitting, lying, rolling over and wagging, in turn. */
function PenPuppy({ breed, at, facing, offset, onPick }) {
  const root = useRef(null)
  const rig = useRef({})
  const state = useRef({})
  const { dims } = petParts(breed)
  // A puppy: smaller than a grown one of its breed
  const size = (breed.look.size ?? 1) * 0.72
  const world = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ clock, camera }, delta) => {
    if (!root.current) return
    root.current.getWorldPosition(world)
    if (camera.position.distanceTo(world) > FAR) return
    const time = clock.elapsedTime + offset * BEAT
    const act = PEN_ACTS[Math.floor(time / BEAT) % PEN_ACTS.length]
    posePet(rig.current, dims, { act, speed: 0, joy: 0.9, time: clock.elapsedTime, delta: Math.min(delta, 0.1), s: state.current, lookYaw: Math.sin(time * 0.6) * 0.5 })
    root.current.rotation.y = facing + (state.current.spin ?? 0)
  })
  const handlers = onPick
    ? {
        onClick: (event) => {
          if (event.delta > 8) return
          event.stopPropagation()
          onPick(breed.id)
        },
        onPointerOver: (event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        },
        onPointerOut: () => {
          document.body.style.cursor = ''
        },
      }
    : {}
  return (
    <group position={[at.x, 0.06, at.z]}>
      <group ref={root} scale={size} {...handlers}>
        <PetBody breed={breed} rig={rig} onPick={onPick} />
      </group>
    </group>
  )
}

/** The pen: a low picket fence round a patch of grass, the puppies inside. */
function Pen({ onPick }) {
  const s = shopShapes()
  const { x, z, half } = PET_SHOP_SPOTS.pen
  const breeds = useMemo(() => pensBreeds(), [])
  const pickets = []
  for (const side of [-1, 1]) {
    for (let k = -half; k <= half + 0.01; k += half / 4) {
      pickets.push([x + k, z + side * half])
      if (Math.abs(k) < half - 0.01) pickets.push([x + side * half, z + k])
    }
  }
  // Side by side across the pen, each looking out at visitors a little its own way (a puppy reaches
  // about 0.8 m ahead of its hips and 0.3 m behind, so this keeps them apart and inside the fence)
  const spots = [
    { x: x - 0.68, z: z - 0.45, facing: 0.35 },
    { x: x, z: z - 0.2, facing: -0.1 },
    { x: x + 0.68, z: z - 0.5, facing: -0.4 },
  ]
  return (
    <>
      <Part geometry={s.box} color="#8cc46a" position={[x, 0.03, z]} scale={[half * 2, 0.06, half * 2]} />
      {pickets.map(([px, pz]) => (
        <Part key={`${px.toFixed(2)}:${pz.toFixed(2)}`} geometry={s.box} color="#ffffff" position={[px, 0.32, pz]} scale={[0.07, 0.64, 0.07]} />
      ))}
      {[-1, 1].map((side) => (
        <group key={side}>
          <Part geometry={s.box} color="#ffffff" position={[x, 0.48, z + side * half]} scale={[half * 2, 0.06, 0.05]} />
          <Part geometry={s.box} color="#ffffff" position={[x + side * half, 0.48, z]} scale={[0.05, 0.06, half * 2]} />
        </group>
      ))}
      {breeds.map((breed, i) => (
        <PenPuppy key={breed.id} breed={breed} at={spots[i]} facing={spots[i].facing} offset={i * 1.7} onPick={onPick} />
      ))}
    </>
  )
}

/** Penny's shop, Penny behind its counter facing where visitors arrive, the pen and a kennel on show. */
export function PetShop({ onPuppy = null }) {
  const s = shopShapes()
  const turn = useRef(null)
  const body = useRef(null)
  const stride = useRef({ phase: 0, amount: 0 })
  const y = useMemo(() => heightAt(PET_SHOP.x, PET_SHOP.z), [])
  const sign = useSign()
  const kennel = kennelModel()
  const { shop, penny, kennel: kennelAt } = PET_SHOP_SPOTS
  const back = shop.z - shop.depth / 2
  useFrame(({ clock }) => {
    // Penny looks out for visitors
    if (turn.current) turn.current.rotation.y = Math.sin(clock.elapsedTime * 0.45 + 0.6) * 0.3
  })
  useEffect(
    () => () => {
      document.body.style.cursor = ''
    },
    [],
  )
  return (
    <group position={[PET_SHOP.x, y, PET_SHOP.z]} rotation-y={PET_SHOP.facing}>
      {/* Floor, back and side walls */}
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 0.09, shop.z + 0.1]} scale={[shop.width + 0.2, 0.18, shop.depth + 0.2]} />
      <Part geometry={s.box} color={WALL} position={[0, 1.48, back + 0.07]} scale={[shop.width, 2.6, 0.14]} />
      {[-1, 1].map((side) => (
        <Part key={side} geometry={s.box} color={WALL} position={[side * (shop.width / 2 - 0.07), 1.48, shop.z]} scale={[0.14, 2.6, shop.depth]} />
      ))}
      {/* Shelves of dog food on the back wall: bags and tins in the shop's colours */}
      {[1.05, 1.75].map((shelfY, row) => (
        <group key={shelfY}>
          <Part geometry={s.box} color={PALETTE.woodDark} position={[0, shelfY, back + 0.3]} scale={[shop.width - 0.5, 0.06, 0.36]} />
          {[-1.2, -0.75, -0.3, 0.15, 0.6, 1.05].map((bagX, i) => (
            <Part key={bagX} geometry={s.box} color={['#f2b544', '#e0608f', '#5fb4e8', '#8cc46a'][(i + row) % 4]} position={[bagX, shelfY + 0.2, back + 0.3]} scale={[0.3, 0.34, 0.22]} />
          ))}
        </group>
      ))}
      {/* The counter, with a bowl of treats and a bone on it */}
      <Part geometry={s.box} color={TRIM} position={[0, 0.68, -0.2]} scale={[shop.width - 0.4, 1, 0.5]} />
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 1.22, -0.2]} scale={[shop.width - 0.2, 0.08, 0.65]} />
      <Part geometry={s.bowl} color="#5fb4e8" position={[-0.9, 1.31, -0.2]} />
      <Part geometry={s.box} color="#fff6e0" position={[0.8, 1.3, -0.15]} rotation={[0, 0.5, 0]} scale={[0.32, 0.06, 0.08]} />
      {/* A pitched roof over it all */}
      {[-1, 1].map((side) => (
        <Part key={side} geometry={s.box} color={ROOF} position={[side * 0.98, 3.12, shop.z + 0.15]} rotation={[0, 0, -side * 0.38]} scale={[2.2, 0.14, shop.depth + 0.8]} />
      ))}
      {/* The striped awning over the counter */}
      {Array.from({ length: 6 }, (_, i) => (
        <Part key={i} geometry={s.box} color={STRIPES[i % 2]} position={[-shop.width / 2 + 0.3 + i * 0.6, 2.42, 0.38]} rotation={[0.38, 0, 0]} scale={[0.6, 0.05, 0.95]} />
      ))}
      {/* Its sign, at the front under the roof */}
      <Part geometry={s.box} color={PALETTE.woodDark} position={[0, 2.95, 0.02]} scale={[2.9, 0.62, 0.1]} />
      <mesh geometry={s.plane} position={[0, 2.95, 0.08]} scale={[2.75, 0.52, 1]}>
        <meshBasicMaterial {...SIGN_DEPTH} map={sign} toneMapped={false} />
      </mesh>
      {/* Penny, behind the counter */}
      <group ref={turn} position={[penny.x, 0.18, penny.z]}>
        <Person name={`${PET_SHOP_KEEPER} · Pet shop`} seed="penny-pets" gender="girl" style="s=2;c=3;o=5;h=bun;t=tee;b=shorts" body={body} stride={stride} objectName="petshop" />
      </group>
      {/* The puppies' pen, and a kennel on show */}
      <Pen onPick={onPuppy} />
      <group position={[kennelAt.x, 0, kennelAt.z]} rotation-y={-0.4} scale={0.75}>
        <Model built={kennel} ink="#5a3a22" />
      </group>
    </group>
  )
}

/** Tells the page whether the walker is at the pet shop's counter; checked five times a second. */
export function PetShopWatch({ onShop }) {
  const last = useRef({ at: 0, here: undefined })
  useFrame(({ scene, clock }) => {
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const here = Math.hypot(PET_SHOP_COUNTER.x - visitor.position.x, PET_SHOP_COUNTER.z - visitor.position.z) <= PET_SHOP_REACH
    if (here !== last.current.here) {
      last.current.here = here
      onShop(here)
    }
  })
  return null
}

/** The button at the pet shop's counter: opens Penny's shop. */
export function PetShopButton({ onOpen }) {
  return (
    <button type="button" className={styles.button} onClick={onOpen}>
      <PawPrintIcon size={20} weight="fill" aria-hidden="true" />
      Pets with {PET_SHOP_KEEPER}
    </button>
  )
}

/** A breed by id, or the first in the shop: what the panel opens on. */
export const shopBreed = (id) => findBreed(id) ?? PET_BREEDS[0]
