'use client'

/**
 * @file components/island/ShowcaseFrame.jsx
 * @description An NFT on show on a mini island: a gold frame resting on a wooden easel, the
 * artwork inside it at its own aspect ratio (config/islandShowcase's image route serves it from
 * this site, as a WebGL texture needs). The art is unlit, so it reads true at dusk and glows a
 * little at night, like a lit painting. A frame whose NFT has left its owner's wallet stands empty.
 * `onOpen`, when given, makes the picture tappable (a drag to turn the view doesn't count).
 * Built standing on y = 0, facing +z, like the starter kit.
 */

import { useEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { showcaseImageUrl } from '@/config/islandShowcase'
import { PALETTE, outline, toon } from './toon'
import { displayTrim } from './harbourModels'

const box = new THREE.BoxGeometry(1, 1, 1)
const plane = new THREE.PlaneGeometry(1, 1)

// The layers on the frame's face, in metres from its middle: the gold board's face, the mat a few
// millimetres proud of it, the art proud of the mat, and the wooden back behind. From far off the
// depth buffer can't tell millimetres apart, so polygon offset also pulls the mat, and the art more,
// toward the camera in depth (not in place): the board never flickers through the picture
const FACE = 0.035
const MAT_Z = FACE + 0.004
const ART_Z = FACE + 0.008
const BACK_Z = -(FACE + 0.006)
const mat = new THREE.MeshBasicMaterial({ color: '#f3ead9', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })

const GOLD = '#d9a441'
// The artwork's longer side, and the moulding round it, in metres
const ART_SIZE = 1.2
const MOULDING = 0.09
// Where the picture's foot rests, and how far the easel leans back
const LEDGE_Y = 0.8
const LEAN = -0.12

/** A toon box with its ink outline. */
function Part({ color, position, rotation = [0, 0, 0], scale }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={box} material={toon(color)} castShadow receiveShadow />
      <mesh geometry={box} material={outline(color)} />
    </group>
  )
}

/** The artwork as a texture once it has loaded (null until then, or for no url), with its aspect. */
function useArtwork(url) {
  const [art, setArt] = useState(null)
  useEffect(() => {
    if (!url) return undefined
    let live = true
    let texture = null
    new THREE.TextureLoader().setCrossOrigin('anonymous').load(
      url,
      (loaded) => {
        if (!live) return loaded.dispose()
        loaded.colorSpace = THREE.SRGBColorSpace
        loaded.anisotropy = 4
        texture = loaded
        const { width, height } = loaded.image
        setArt({ url, texture: loaded, aspect: width && height ? width / height : 1 })
      },
      undefined,
      // Art that won't load leaves the mat showing, the same as a frame still loading
      () => {},
    )
    return () => {
      live = false
      texture?.dispose()
    }
  }, [url])
  return art?.url === url ? art : null
}

/**
 * @param {{ nft: { collection: string, tokenId: string, held?: boolean }|undefined, onOpen?: (() => void)|null }} props
 */
export default function ShowcaseFrame({ nft, onOpen = null }) {
  const held = Boolean(nft) && nft.held !== false
  const art = useArtwork(held ? showcaseImageUrl(nft) : null)
  const gl = useThree((state) => state.gl)

  // Very wide or tall art is held to 2:1 so the frame still fits its easel
  const aspect = Math.min(2, Math.max(0.5, art?.aspect ?? 1))
  const width = aspect >= 1 ? ART_SIZE : ART_SIZE * aspect
  const height = aspect >= 1 ? ART_SIZE / aspect : ART_SIZE
  const outerWidth = width + MOULDING * 2
  const outerHeight = height + MOULDING * 2
  const trim = useMemo(() => displayTrim(outerWidth, outerHeight, MOULDING), [outerWidth, outerHeight])
  useEffect(() => () => trim.dispose(), [trim])

  // Back to the plain cursor if the frame stops being tappable (or goes) while pointed at
  const tappable = Boolean(onOpen) && held
  useEffect(() => {
    if (!tappable) return undefined
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [tappable, gl])
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  const handlers = tappable
    ? {
        onClick: (event) => {
          event.stopPropagation()
          if (event.delta > 8) return
          onOpen()
        },
        onPointerOver: pointer('pointer'),
        onPointerOut: pointer(''),
      }
    : {}

  return (
    <group>
      {/* The easel: two front legs leaning in and back, one behind, and the ledge */}
      {[-1, 1].map((side) => (
        <Part key={side} color={PALETTE.woodDark} position={[side * 0.4, 1.15, 0.05]} rotation={[LEAN, 0, side * 0.1]} scale={[0.07, 2.35, 0.07]} />
      ))}
      <Part color={PALETTE.woodDark} position={[0, 1.05, -0.38]} rotation={[0.33, 0, 0]} scale={[0.07, 2.2, 0.07]} />
      <Part color={PALETTE.wood} position={[0, LEDGE_Y, 0.16]} scale={[1.05, 0.06, 0.18]} />

      {/* The picture leans back with the easel, its foot on the ledge */}
      <group position={[0, LEDGE_Y + 0.03, 0.12]} rotation-x={LEAN} {...handlers}>
        <group position-y={outerHeight / 2}>
          <Part color={GOLD} position={[0, 0, 0]} scale={[outerWidth, outerHeight, FACE * 2]} />
          <mesh geometry={trim} material={toon('#ffffff', { vertexColors: true })} position-z={FACE + 0.003} />
          {/* Seen from behind, a wooden back inside the gold rim, the way a canvas shows its stretcher */}
          <mesh geometry={plane} material={toon(PALETTE.wood, { side: THREE.BackSide })} position-z={BACK_Z} scale={[width, height, 1]} />
          <mesh geometry={plane} material={mat} position-z={MAT_Z} scale={[width + 0.06, height + 0.06, 1]} />
          {art && (
            <mesh geometry={plane} position-z={ART_Z} scale={[width, height, 1]}>
              <meshBasicMaterial map={art.texture} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
            </mesh>
          )}
        </group>
      </group>
    </group>
  )
}
