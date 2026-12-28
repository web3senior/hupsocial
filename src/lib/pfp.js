/**
 * @file lib/pfp.js
 * @description The picture of an account that has none of its own: one of the ready-made ones
 * (config/pfps.js), always the same one for the same address. Pure, so the server, the browser and
 * the share cards agree without anything being stored.
 */

import { PFPS } from '@/config/pfps'

const PFP_DIRECTORY = '/pfp/'

/** @param {string} id One of PFPS. */
export const pfpSrc = (id) => `${PFP_DIRECTORY}${id}.png`

/** FNV-1a: spreads addresses evenly, also those that differ in one character. */
const hash = (text) => {
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
  return value >>> 0
}

/**
 * The ready-made picture an address wears until it has one of its own.
 * @param {string} address In any letter case: one wallet reaches us checksummed and lowercased.
 * @returns {string} A path on this origin.
 */
export const defaultPfp = (address) => pfpSrc(PFPS[hash(String(address ?? '').toLowerCase()) % PFPS.length].id)

/**
 * Whether a resolved picture is one that was handed out. One somebody picked is uploaded like any
 * other picture, so that is their own and answers false.
 * @param {string|null|undefined} src
 */
export const isDefaultPfp = (src) => typeof src === 'string' && src.startsWith(PFP_DIRECTORY)
