'use client'

/**
 * @file components/island/PlotEditor.jsx
 * @description The 3D half of decorating a plot: the draft layout drawn on the plot, a pale disc
 * marking where things can go, and dragging. Press an object to pick it up and drag it across the
 * plot (it stays inside the ring); the camera's orbit pauses while you drag. The panel beside the
 * canvas (PlotEditorPanel) adds, turns, sizes and removes things, names the plot and saves it.
 */

import { useRef } from 'react'
import { PLOT_RADIUS } from '@/config/islandPlots'
import { findStarter } from '@/config/islandDecor'
import { findTreasure } from '@/config/islandDig'
import DecorObject from './DecorObject'
import { heightAt } from './terrain'

/** How far from the plot's centre an object may stand, given its size. */
export const reachFor = (object) => {
  const footprint = findStarter(object.item)?.footprint ?? findTreasure(object.item)?.footprint ?? 1
  return Math.max(0, PLOT_RADIUS - footprint * (object.scale ?? 1) * 0.6 - 0.05)
}

/**
 * @param {{ x: number, y: number, z: number, id: number }} props.plot
 * @param {{ objects: object[], selected: number|null }} props.draft
 * @param {(update: (draft: object) => object) => void} props.onChange
 * @param {{ current: { dragging: boolean } }} props.dragRef shared with the camera, which holds still while dragging
 */
export default function PlotEditor({ plot, draft, onChange, dragRef }) {
  const dragging = useRef(null)

  const pick = (index) => (event) => {
    event.stopPropagation()
    dragging.current = index
    dragRef.current.dragging = true
    onChange((current) => ({ ...current, selected: index }))
  }

  const move = (event) => {
    const index = dragging.current
    if (index === null) return
    event.stopPropagation()
    onChange((current) => {
      const objects = current.objects.slice()
      const object = objects[index]
      if (!object) return current
      let x = event.point.x - plot.x
      let z = event.point.z - plot.z
      const reach = reachFor(object)
      const distance = Math.hypot(x, z)
      if (distance > reach) {
        x = (x / distance) * reach
        z = (z / distance) * reach
      }
      objects[index] = { ...object, x, z }
      return { ...current, objects }
    })
  }

  // The disc lies flat at the plot's height, but the ground falls away towards its rim, so a low
  // thing set out there (a canoe) sits under it. A press on the disc goes to whatever it covers
  const press = (event) => {
    for (const hit of event.intersections) {
      for (let node = hit.object; node; node = node.parent) {
        if (node.userData.decor !== undefined) {
          pick(node.userData.decor)(event)
          return
        }
      }
    }
    event.stopPropagation()
    onChange((current) => ({ ...current, selected: null }))
  }

  const drop = () => {
    dragging.current = null
    dragRef.current.dragging = false
  }

  return (
    <group position={[plot.x, plot.y, plot.z]}>
      {/* Where things can go; it also catches the pointer while dragging */}
      <mesh
        rotation-x={-Math.PI / 2}
        position-y={0.08}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerLeave={drop}
        onPointerDown={press}
      >
        <circleGeometry args={[PLOT_RADIUS, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      {draft.objects.map((object, index) => (
        <group key={index} userData={{ decor: index }}>
          <DecorObject object={{ ...object, y: heightAt(plot.x + object.x, plot.z + object.z) - plot.y }} selected={draft.selected === index} onPointerDown={pick(index)} />
        </group>
      ))}
    </group>
  )
}
