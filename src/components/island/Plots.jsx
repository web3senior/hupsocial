'use client'

/**
 * @file components/island/Plots.jsx
 * @description The plots on Hup Island: on each mini island a little wooden sign with its name or
 * "For sale", the grass tufts growing inside it (never under its owner's things), and whatever its
 * owner has placed on it. `PlotWatch` tells the page which plot the walker stands on.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { PLOT_RADIUS } from '@/config/islandPlots'
import { footprintOf } from '@/lib/islandLayout'
import { MAX_ISLAND_LEVEL, hasPerk } from '@/config/islandLevels'
import { DEFAULT_PFP, useProfile } from '@/hooks/useProfile'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import DecorObject from './DecorObject'
import IslandPerks from './IslandPerks'
import IslandTv from './IslandTv'
import { GrassTufts } from './Scenery'
import { SIGN_DEPTH, PALETTE, outline, toon } from './toon'
import { PLOTS, heightAt, islandProps, plotAt } from './terrain'

// --- The sign ---

const SIGN_CANVAS = { width: 1000, height: 352 }
const SIGN_INK = '#4a2f1f'
const SIGN_WOOD = '#9a6a3c'
const SIGN_GOLD = '#e0a526'

/** A five-pointed star centred on (x, y). */
const drawStar = (g, x, y, r, fill, stroke) => {
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 ? r * 0.46 : r
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
  }
  g.closePath()
  g.fillStyle = fill
  g.fill()
  g.lineJoin = 'round'
  g.lineWidth = 5
  g.strokeStyle = stroke
  g.stroke()
}

/** The owner's picture in a ring, cropped to fill it; their initial when there's no picture. */
const drawPicture = (g, picture, initial, { x, y, r, ring }) => {
  g.save()
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.closePath()
  g.fillStyle = '#f1dfc2'
  g.fill()
  g.clip()
  if (picture) {
    const side = Math.min(picture.naturalWidth, picture.naturalHeight)
    g.drawImage(picture, (picture.naturalWidth - side) / 2, (picture.naturalHeight - side) / 2, side, side, x - r, y - r, r * 2, r * 2)
  } else {
    g.fillStyle = SIGN_WOOD
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `800 ${Math.round(r * 1.05)}px system-ui, sans-serif`
    g.fillText(initial, x, y + r * 0.06)
  }
  g.restore()
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.lineWidth = 10
  g.strokeStyle = ring
  g.stroke()
}

/** The island's level as a big round badge: "LEVEL" over its number. */
const drawLevel = (g, level, golden, { x, y, r }) => {
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  const fill = g.createLinearGradient(x, y - r, x, y + r)
  fill.addColorStop(0, golden ? '#ffd95a' : '#ffcf5c')
  fill.addColorStop(1, golden ? '#e0a526' : '#e9a23b')
  g.fillStyle = fill
  g.fill()
  g.lineWidth = 10
  g.strokeStyle = '#a8701c'
  g.stroke()
  g.beginPath()
  g.arc(x, y, r - 16, 0, Math.PI * 2)
  g.lineWidth = 4
  g.strokeStyle = 'rgba(255,255,255,0.55)'
  g.stroke()
  g.fillStyle = '#5a3a12'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '800 30px system-ui, sans-serif'
  g.fillText('LEVEL', x, y - r * 0.48)
  g.font = `900 ${Math.round(r * 1.15)}px system-ui, sans-serif`
  g.fillText(String(level), x, y + r * 0.16)
}

/**
 * A sign's face, drawn to a canvas: for an owned island the owner's picture, the island's name and
 * number, a star for every level filled up to its own and the level in a big badge; for one on sale, its
 * number and "For sale".
 */
const signTexture = ({ title, sub, owned, level, golden, picture }) => {
  const { width, height } = SIGN_CANVAS
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  // The panel, with a thin inner rule
  g.fillStyle = '#fff6e6'
  g.beginPath()
  g.roundRect(6, 6, width - 12, height - 12, 40)
  g.fill()
  g.lineWidth = 10
  g.strokeStyle = golden ? SIGN_GOLD : SIGN_WOOD
  g.stroke()
  g.lineWidth = 3
  g.strokeStyle = golden ? 'rgba(224,165,38,0.45)' : 'rgba(154,106,60,0.3)'
  g.beginPath()
  g.roundRect(24, 24, width - 48, height - 48, 26)
  g.stroke()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (!owned) {
    g.fillStyle = SIGN_INK
    g.font = '800 104px system-ui, sans-serif'
    g.fillText(title, width / 2, 136, width - 90)
    // A green tag for the sale
    g.font = '700 50px system-ui, sans-serif'
    const tag = g.measureText(sub).width + 64
    g.fillStyle = '#3fa86a'
    g.beginPath()
    g.roundRect(width / 2 - tag / 2, 210, tag, 74, 37)
    g.fill()
    g.fillStyle = '#ffffff'
    g.fillText(sub, width / 2, 249)
  } else {
    const ring = golden ? SIGN_GOLD : SIGN_WOOD
    drawPicture(g, picture, (title.trim()[0] ?? '#').toUpperCase(), { x: 168, y: height / 2, r: 118, ring })
    drawLevel(g, level, golden, { x: width - 150, y: height / 2, r: 112 })
    // Between the picture and the badge
    const middle = (310 + width - 285) / 2
    const room = width - 285 - 310
    g.fillStyle = SIGN_INK
    g.font = '800 78px system-ui, sans-serif'
    g.fillText(title, middle, 104, room)
    g.fillStyle = SIGN_WOOD
    g.font = '600 44px system-ui, sans-serif'
    g.fillText(sub, middle, 174, room)
    // A star for every level there is, filled up to this one, spaced to fit between the picture and the badge
    const gap = Math.min(72, (room - 70) / (MAX_ISLAND_LEVEL - 1))
    const star = Math.min(29, gap * 0.42)
    for (let i = 0; i < MAX_ISLAND_LEVEL; i++) {
      const filled = i < level
      drawStar(g, middle + (i - (MAX_ISLAND_LEVEL - 1) / 2) * gap, 258, star, filled ? (golden ? '#ffcc33' : '#f2b632') : '#efe2cb', filled ? '#a8701c' : '#d8c4a2')
    }
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** A picture loaded for drawing on a canvas (same-origin through our image proxy), or null. */
function usePicture(url) {
  const [loaded, setLoaded] = useState(null)
  useEffect(() => {
    if (!url) return undefined
    let live = true
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => live && setLoaded({ url, image })
    image.src = url
    return () => {
      live = false
    }
  }, [url])
  return loaded?.url === url ? loaded.image : null
}

/** The owner's profile picture as a small still, or null for none (or the default one). */
function useOwnerPicture(owner) {
  const { profile } = useProfile(owner ?? null)
  const source = profile?.profileImage && profile.profileImage !== DEFAULT_PFP ? profile.profileImage : null
  // The profile's own copy when it's already ours (the one every avatar shows, so cached); anything
  // else through our proxy, since a canvas only draws a picture from another site if it allows it
  return usePicture(source ? (source.startsWith('/') ? source : resolveStorageImageUrl(source, { width: 384 })) : null)
}

// A wide board on two posts under a top rail. The posts stop just inside the board's bottom edge,
// below its face, so they never poke through over the picture or the text
const SIGN = { width: 3.1, height: 1.12, centre: 2.02 }
const signShapes = {
  post: new THREE.CylinderGeometry(0.09, 0.11, 1.52, 8),
  board: new THREE.BoxGeometry(SIGN.width, SIGN.height, 0.08),
  rail: new THREE.BoxGeometry(SIGN.width + 0.2, 0.12, 0.18),
  face: new THREE.PlaneGeometry(SIGN.width - 0.1, SIGN.height - 0.08),
}

/** Where the sign stands: on the grass top's edge, off to one side of the bridge from the main island. */
const SIGN_RADIUS = 7
const SIGN_TURN = 0.6

/**
 * One island's sign. Owned, it shows its owner's picture, name and level; tapped, it opens the
 * owner's card (a drag to look around doesn't count).
 */
function Sign({ plotId, held, lift, onPick = null }) {
  const owned = Boolean(held)
  const level = owned ? Math.max(1, Number(held.level) || 1) : 0
  const golden = owned && hasPerk(level, 'beacon')
  const title = owned ? held.name || `Island #${plotId}` : `Island #${plotId}`
  const sub = owned ? (held.name ? `Island #${plotId}` : 'Owned') : 'For sale'
  const picture = useOwnerPicture(owned ? held.owner : null)
  const map = useMemo(() => signTexture({ title, sub, owned, level, golden, picture }), [title, sub, owned, level, golden, picture])
  useEffect(() => () => map.dispose(), [map])
  const gl = useThree((state) => state.gl)
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  const handlers = onPick
    ? {
        onClick: (event) => {
          event.stopPropagation()
          // A drag to turn the view that ends over the sign is not a tap on it
          if (event.delta > 8) return
          onPick()
        },
        onPointerOver: pointer('pointer'),
        onPointerOut: pointer(''),
      }
    : {}
  // Back to the plain cursor if the sign stops being tappable (or goes) while pointed at
  const tappable = Boolean(onPick)
  useEffect(() => {
    if (!tappable) return undefined
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [tappable, gl])
  const wood = golden ? SIGN_GOLD : PALETTE.wood
  const trim = golden ? '#b8862f' : PALETTE.woodDark
  const postTop = SIGN.centre - SIGN.height / 2 + 0.02
  return (
    <group position={[0, lift, SIGN_RADIUS]} {...handlers}>
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={signShapes.post} material={toon(trim)} position={[side * (SIGN.width / 2 - 0.3), postTop - 0.76, 0]} castShadow />
      ))}
      <mesh geometry={signShapes.board} material={toon(wood)} position-y={SIGN.centre} castShadow />
      <mesh geometry={signShapes.board} material={outline(wood)} position-y={SIGN.centre} />
      <mesh geometry={signShapes.rail} material={toon(trim)} position-y={SIGN.centre + SIGN.height / 2 + 0.04} castShadow />
      <mesh geometry={signShapes.rail} material={outline(trim)} position-y={SIGN.centre + SIGN.height / 2 + 0.04} />
      {[1, -1].map((side) => (
        <mesh key={side} geometry={signShapes.face} position={[0, SIGN.centre, side * 0.045]} rotation-y={side < 0 ? Math.PI : 0}>
          <meshBasicMaterial {...SIGN_DEPTH} map={map} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

const speakerShapes = {
  cabinet: new THREE.BoxGeometry(0.62, 0.9, 0.46),
  face: new THREE.BoxGeometry(0.52, 0.8, 0.02),
  woofer: new THREE.CylinderGeometry(0.19, 0.19, 0.05, 24).rotateX(Math.PI / 2),
  ring: new THREE.TorusGeometry(0.21, 0.03, 8, 32),
  tweeter: new THREE.CylinderGeometry(0.08, 0.08, 0.05, 16).rotateX(Math.PI / 2),
  cap: new THREE.SphereGeometry(0.065, 12, 8),
  bar: new THREE.BoxGeometry(0.09, 1, 0.09).translate(0, 0.5, 0),
  foot: new THREE.BoxGeometry(0.1, 0.06, 0.1),
  head: new THREE.SphereGeometry(0.09, 10, 8).scale(1.25, 1, 1),
  stem: new THREE.BoxGeometry(0.03, 0.32, 0.03),
  hit: new THREE.BoxGeometry(1, 2.2, 1),
}
// Equalizer bars on top and the notes that float up, one bright colour each
const BAR_COLORS = ['#ff5c8a', '#ffc94a', '#5ce1a6', '#5cc8ff', '#b27bff']
const NOTE_COLORS = ['#ff5c8a', '#5cc8ff', '#ffc94a']
const barGlow = BAR_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }))
const noteGlow = NOTE_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }))
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })

/** One music note: a tilted head and its stem. */
function Note({ material }) {
  return (
    <>
      <mesh geometry={speakerShapes.head} material={material} rotation-z={0.4} />
      <mesh geometry={speakerShapes.stem} material={material} position={[0.09, 0.15, 0]} />
    </>
  )
}

/**
 * A colourful speaker beside the sign of an island with a sound. While its sound plays for you the
 * woofer thumps, the ring round it cycles through the rainbow, the equalizer bars on top bounce and
 * notes float up; paused, it sits dark and still. A tap on it pauses or plays that island's sound,
 * for you only (a drag to look around doesn't count).
 */
function Speaker({ playing, paused, onToggle }) {
  const woofer = useRef(null)
  const bars = useRef(null)
  const notes = useRef(null)
  const body = useRef(null)
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff5c8a' }), [])
  useEffect(() => () => ring.dispose(), [ring])
  const gl = useThree((state) => state.gl)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    notes.current.visible = playing
    if (!playing) {
      woofer.current.scale.setScalar(1)
      body.current.scale.setScalar(1)
      bars.current.children.forEach((bar) => bar.scale.set(1, 0.05, 1))
      ring.color.set(paused ? '#6b6478' : '#ff5c8a')
      return
    }
    const beat = Math.max(0, Math.sin(t * 9)) ** 2
    woofer.current.scale.setScalar(1 + beat * 0.16)
    body.current.scale.set(1 + beat * 0.025, 1 - beat * 0.02, 1 + beat * 0.025)
    ring.color.setHSL(THREE.MathUtils.euclideanModulo(t * 0.25, 1), 0.85, 0.62)
    bars.current.children.forEach((bar, i) => {
      bar.scale.set(1, 0.08 + Math.abs(Math.sin(t * (5 + i * 1.7) + i * 1.3)) * 0.32, 1)
    })
    notes.current.children.forEach((note, i) => {
      const rise = THREE.MathUtils.euclideanModulo(t * 0.42 + i / 3, 1)
      note.position.set((i - 1) * 0.2 + Math.sin(t * 2 + i * 3) * 0.1, 1.25 + rise * 1.2, 0.05)
      note.rotation.z = Math.sin(t * 3 + i) * 0.3
      note.scale.setScalar(Math.sin(Math.PI * rise) * 1.1)
    })
  })
  const pointer = (cursor) => (event) => {
    event.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  return (
    <group
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta > 8) return
        onToggle()
      }}
      onPointerOver={pointer('pointer')}
      onPointerOut={pointer('')}
    >
      <mesh geometry={speakerShapes.hit} material={hitMaterial} position-y={1.1} />
      <group ref={body}>
        {[-1, 1].map((x) =>
          [-1, 1].map((z) => <mesh key={`${x}${z}`} geometry={speakerShapes.foot} material={toon('#2a2433')} position={[x * 0.24, 0.03, z * 0.16]} />),
        )}
        <mesh geometry={speakerShapes.cabinet} material={toon(paused ? '#8a7f99' : '#ff7bab')} position-y={0.51} castShadow />
        <mesh geometry={speakerShapes.cabinet} material={outline(paused ? '#8a7f99' : '#ff7bab')} position-y={0.51} />
        <mesh geometry={speakerShapes.face} material={toon(paused ? '#4a4356' : '#5b3d8f')} position={[0, 0.51, 0.23]} />
        <mesh ref={woofer} geometry={speakerShapes.woofer} material={toon('#1d1924')} position={[0, 0.36, 0.25]} />
        <mesh geometry={speakerShapes.ring} material={ring} position={[0, 0.36, 0.27]} />
        <mesh geometry={speakerShapes.cap} material={toon(paused ? '#8a7f99' : '#ffd84a')} position={[0, 0.36, 0.28]} />
        <mesh geometry={speakerShapes.tweeter} material={toon('#1d1924')} position={[0, 0.74, 0.25]} />
        <mesh geometry={speakerShapes.cap} material={toon(paused ? '#8a7f99' : '#5cc8ff')} position={[0, 0.74, 0.27]} scale={0.6} />
        <group ref={bars} position-y={0.96}>
          {barGlow.map((material, i) => (
            <mesh key={i} geometry={speakerShapes.bar} material={material} position-x={(i - 2) * 0.11} scale={[1, 0.05, 1]} />
          ))}
        </group>
      </group>
      <group ref={notes} visible={false}>
        {noteGlow.map((material, i) => (
          <group key={i}>
            <Note material={material} />
          </group>
        ))}
      </group>
    </group>
  )
}

// The speaker stands beside the sign, on the side away from the bridge
const SPEAKER_SIDE = 2.1

/**
 * @param {Map<number, { owner: string, name: string, objects: object[] }>} props.sold sold plots by id
 * @param {number|null} props.editing the plot open in the editor, drawn by the editor instead
 * @param {Map<number, string>} [props.sounds] owners' sound URLs by plot id: those islands get a speaker
 * @param {number|null} [props.playing] the island whose sound you're hearing now
 * @param {Set<number>} [props.paused] islands whose sound you paused by tapping their speaker
 * @param {(plotId: number) => void} [props.onSpeaker] a tap on an island's speaker
 * @param {(plotId: number) => void} [props.onOwner] a tap on an owned island's sign
 * @param {(nft: { collection: string, tokenId: string }) => void} [props.onShowcase] a tap on an NFT frame
 * @param {(plotId: number) => void} [props.onTv] a tap on an island's TV
 */
export default function Plots({ sold, editing, sounds, playing = null, paused, onSpeaker, onOwner, onShowcase, onTv }) {
  // The grass inside each island, cleared from under (and just round) whatever its owner has placed
  const tufts = useMemo(
    () =>
      PLOT_TUFTS.filter((tuft) => {
        const objects = sold.get(tuft.plot)?.objects
        if (!objects?.length) return true
        const plot = PLOTS[tuft.plot - 1]
        return objects.every((object) => Math.hypot(plot.x + object.x - tuft.x, plot.z + object.z - tuft.z) > (footprintOf(object.item) ?? 1) * (object.scale ?? 1) + TUFT_CLEARANCE)
      }),
    [sold],
  )
  return (
    <>
      <GrassTufts tufts={tufts} />
      {PLOTS.map((plot) => {
        const held = sold.get(plot.id)
        const facing = Math.atan2(-plot.x, -plot.z) + SIGN_TURN
        const lift = heightAt(plot.x + Math.sin(facing) * SIGN_RADIUS, plot.z + Math.cos(facing) * SIGN_RADIUS) - plot.y
        return (
          <group key={plot.id} position={[plot.x, plot.y, plot.z]}>
            <group rotation-y={facing}>
              <Sign plotId={plot.id} held={held} lift={lift} onPick={held && onOwner ? () => onOwner(plot.id) : null} />
              {sounds?.has(plot.id) && (
                <group
                  position={[
                    SPEAKER_SIDE,
                    heightAt(plot.x + Math.cos(facing) * SPEAKER_SIDE + Math.sin(facing) * SIGN_RADIUS, plot.z - Math.sin(facing) * SPEAKER_SIDE + Math.cos(facing) * SIGN_RADIUS) - plot.y,
                    SIGN_RADIUS,
                  ]}
                >
                  <Speaker playing={playing === plot.id} paused={Boolean(paused?.has(plot.id))} onToggle={() => onSpeaker?.(plot.id)} />
                </group>
              )}
            </group>
            {held?.level > 1 && (
              // Perks stand in world space: undo this group's move
              <group position={[-plot.x, -plot.y, -plot.z]}>
                <IslandPerks plotId={plot.id} level={held.level} />
              </group>
            )}
            {held?.tv && (
              // The island's TV, in world space too (lib/islandTv.js)
              <group position={[-plot.x, -plot.y, -plot.z]}>
                <IslandTv plotId={plot.id} screen={held.tv} onOpen={onTv ? () => onTv(plot.id) : null} />
              </group>
            )}
            {held &&
              editing !== plot.id &&
              held.objects.map((object, i) => <DecorObject key={i} object={{ ...object, y: heightAt(plot.x + object.x, plot.z + object.z) - plot.y }} onShowcase={onShowcase} />)}
          </group>
        )
      })}
    </>
  )
}

const PLOT_TUFTS = islandProps().tufts.filter((tuft) => tuft.plot !== null)
/** How far past an owner's thing (its footprint) the grass keeps clear, in metres. */
const TUFT_CLEARANCE = 0.3

// An owner's sound carries this far past the island's buildable edge, fading out over the distance
const HEAR_FALLOFF = 22

/**
 * Tells the page which owner's sound is in earshot and how loud (checked five times a second):
 * the nearest island with a sound, at full level on it, fading to nothing HEAR_FALLOFF metres out.
 * @param {Map<number, string>} props.sounds sound URLs by plot id
 */
export function SoundWatch({ sounds, onSound }) {
  const last = useRef({ at: 0, url: null, level: 0, plot: null })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.2) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    let best = null
    for (const [id, url] of sounds) {
      const plot = PLOTS[id - 1]
      if (!plot || !url) continue
      const distance = Math.hypot(plot.x - visitor.position.x, plot.z - visitor.position.z)
      if (!best || distance < best.distance) best = { id, url, distance }
    }
    const level = best ? Math.max(0, Math.min(1, 1 - (best.distance - PLOT_RADIUS) / HEAR_FALLOFF)) : 0
    const url = level > 0 ? best.url : null
    const plot = level > 0 ? best.id : null
    if (url !== last.current.url || plot !== last.current.plot || Math.abs(level - last.current.level) > 0.04 || (level === 0) !== (last.current.level === 0)) {
      last.current.url = url
      last.current.level = level
      last.current.plot = plot
      onSound({ url, level, plot })
    }
  })
  return null
}

/** Tells the page which plot the walker is standing on (checked a few times a second). */
export function PlotWatch({ onPlot }) {
  const last = useRef({ at: 0, plot: undefined })
  useFrame(({ scene, clock }) => {
    // The clock restarts at 0 when the frame loop pauses (a hidden tab, a wallet popup): check then too
    const since = clock.elapsedTime - last.current.at
    if (since >= 0 && since < 0.25) return
    last.current.at = clock.elapsedTime
    const visitor = scene.getObjectByName('visitor')
    if (!visitor) return
    const plot = plotAt(visitor.position.x, visitor.position.z)?.id ?? null
    if (plot !== last.current.plot) {
      last.current.plot = plot
      onPlot(plot)
    }
  })
  return null
}
