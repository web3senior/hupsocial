'use client'

/**
 * @file components/island/EventBeacons.jsx
 * @description A sign floating over each island with an event on now (useIslandEvents' `live`):
 * a red LIVE badge, the event's emoji and title, bobbing high enough to be seen from the main
 * island and on the map. A tap opens the events list on it. Drawn in world space.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { findPlot } from '@/config/islandPlots'
import { findEventKind } from '@/config/islandEvents'

const SIZE = { width: 512, height: 128 }
const SCALE = { width: 6.4, height: 1.6 }
const HEIGHT = 8.5

function beaconTexture(event) {
  const canvas = document.createElement('canvas')
  canvas.width = SIZE.width
  canvas.height = SIZE.height
  const g = canvas.getContext('2d')
  g.fillStyle = 'rgba(16, 18, 28, 0.82)'
  g.beginPath()
  g.roundRect(4, 4, SIZE.width - 8, SIZE.height - 8, 40)
  g.fill()
  g.fillStyle = '#e5484d'
  g.beginPath()
  g.roundRect(22, 34, 104, 60, 30)
  g.fill()
  g.fillStyle = '#ffffff'
  g.font = '800 34px system-ui, sans-serif'
  g.textBaseline = 'middle'
  g.fillText('LIVE', 36, 66)
  g.font = '600 38px system-ui, sans-serif'
  const text = `${findEventKind(event.kind)?.emoji ?? '🎉'} ${event.title}`
  let line = text
  while (line.length > 4 && g.measureText(line).width > SIZE.width - 170) line = line.slice(0, -2)
  g.fillText(line === text ? text : `${line.trimEnd()}…`, 144, 66)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

function Beacon({ event, onPick }) {
  const plot = findPlot(event.plot)
  const sprite = useRef(null)
  const gl = useThree((state) => state.gl)
  const material = useMemo(() => new THREE.SpriteMaterial({ map: beaconTexture(event), depthWrite: false, toneMapped: false }), [event])
  useEffect(
    () => () => {
      material.map?.dispose()
      material.dispose()
      gl.domElement.style.cursor = ''
    },
    [material, gl],
  )
  useFrame(({ clock }) => {
    if (sprite.current) sprite.current.position.y = (plot?.y ?? 0) + HEIGHT + Math.sin(clock.elapsedTime * 1.4 + event.id) * 0.25
  })
  if (!plot) return null
  const pointer = (cursor) => (hover) => {
    hover.stopPropagation()
    gl.domElement.style.cursor = cursor
  }
  return (
    <sprite
      ref={sprite}
      material={material}
      position={[plot.x, plot.y + HEIGHT, plot.z]}
      scale={[SCALE.width, SCALE.height, 1]}
      renderOrder={3}
      onClick={(tap) => {
        tap.stopPropagation()
        if (tap.delta <= 8) onPick?.(event.id)
      }}
      onPointerOver={pointer('pointer')}
      onPointerOut={pointer('')}
    />
  )
}

/**
 * @param {Array<object>} props.live the events on now (one sign per island: the first)
 * @param {(id: number) => void} [props.onPick] a tap on a sign
 */
export default function EventBeacons({ live, onPick }) {
  const shown = useMemo(() => {
    const seen = new Set()
    return live.filter((event) => !seen.has(event.plot) && seen.add(event.plot))
  }, [live])
  return shown.map((event) => <Beacon key={`${event.id}:${event.title}`} event={event} onPick={onPick} />)
}
