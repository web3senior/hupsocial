/**
 * @file lib/islandLayout.js
 * @description What stands on a Hup Island plot, shared by the browser (the editor and agent
 * cards) and the server (lib/islandShop.js): the shape of a layout, the checks it must pass, and
 * the exact message its owner signs to save it. Pure: no database, no wallet.
 *
 * A layout is a list of { item, x, z, rotation, scale }: x and z in metres from the plot's centre,
 * rotation in radians about the vertical, scale 0.5 to 2. The signed message carries a digest of
 * the normalised list, the plot's name and the time, so a signature saves exactly that layout once.
 */

import { keccak256, stringToBytes } from 'viem'
import { MAX_PLOT_OBJECTS, PLOT_NAME_MAX, PLOT_RADIUS } from '@/config/islandPlots'
import { findStarter } from '@/config/islandDecor'
import { findTreasure } from '@/config/islandDig'

/** How long a signed layout stays good to save, in seconds. */
export const LAYOUT_SIGNATURE_TTL = 10 * 60

const round = (value, places = 3) => Math.round(Number(value) * 10 ** places) / 10 ** places

export class LayoutError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/**
 * Checks and tidies a layout: starter kit objects and legendary finds (whether the owner holds
 * enough of those is checked where it's saved), each inside the buildable area.
 * @returns {Array<{ item: string, x: number, z: number, rotation: number, scale: number }>}
 */
export function normalizeLayout(objects) {
  if (!Array.isArray(objects)) throw new LayoutError('A layout is a list of objects')
  if (objects.length > MAX_PLOT_OBJECTS) throw new LayoutError(`An island holds at most ${MAX_PLOT_OBJECTS} objects`)
  return objects.map((object, index) => {
    const item = String(object?.item ?? '')
    const footprint = findStarter(item)?.footprint ?? findTreasure(item)?.footprint
    if (footprint === undefined) throw new LayoutError(`Object ${index + 1} is not in the starter kit or your treasures`)
    const scale = Math.min(2, Math.max(0.5, round(object.scale ?? 1, 2)))
    const x = round(object.x)
    const z = round(object.z)
    const rotation = round((((Number(object.rotation) || 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))
    if (![x, z].every(Number.isFinite)) throw new LayoutError(`Object ${index + 1} needs a position`)
    // The whole object stays on the plot: its centre at least its footprint in from the edge
    if (Math.hypot(x, z) + footprint * scale * 0.6 > PLOT_RADIUS) throw new LayoutError(`Object ${index + 1} sticks out past the island’s grass`)
    return { item, x, z, rotation, scale }
  })
}

/** A plot name: trimmed, single-spaced, at most PLOT_NAME_MAX characters. */
export const normalizePlotName = (name) => {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim()
  if ([...clean].length > PLOT_NAME_MAX) throw new LayoutError(`An island name is at most ${PLOT_NAME_MAX} characters`)
  return clean
}

/** The digest of a normalised layout, as its signature covers it. */
export const layoutDigest = (objects) => keccak256(stringToBytes(JSON.stringify(objects.map(({ item, x, z, rotation, scale }) => [item, x, z, rotation, scale]))))

/**
 * An island's sound: an ipfs:// or https:// audio link, '' for none, or undefined to keep the saved
 * one (an agent's layout leaves the owner's sound alone).
 */
export const normalizeSound = (value) => {
  if (value === undefined) return undefined
  if (value === null || value === '') return ''
  const url = String(value).trim()
  if (url.length > 255 || !/^(ipfs:\/\/|https:\/\/)\S+$/.test(url)) throw new LayoutError('The sound must be an uploaded audio file')
  return url
}

/** The message a plot's owner signs to save its layout, name and sound. */
export const islandLayoutMessage = ({ address, plot, objects, name, sound, signedAt }) =>
  [
    'Hup Island: save my island',
    `Island: #${plot}`,
    `Name: ${name || '(none)'}`,
    `Sound: ${sound === undefined ? '(unchanged)' : sound || '(none)'}`,
    `Objects: ${objects.length}`,
    `Layout: ${layoutDigest(objects)}`,
    `Wallet: ${String(address).toLowerCase()}`,
    `Signed: ${signedAt}`,
  ].join('\n')

