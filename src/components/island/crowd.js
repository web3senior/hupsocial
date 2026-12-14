/**
 * @file components/island/crowd.js
 * @description Who stands where on this page, outside live presence: the page's own beach-goers
 * (BeachWalkers) and you. Walker bumps you into the beach-goers as it does into other players, and
 * the beach-goers step round you and each other, so nobody walks through anybody like a ghost.
 * Written every frame by whoever moves (like terrain's PIECE_SOLIDS, kept here rather than passed
 * down the scene), read the same frame by everyone else.
 */

/** The beach-goers, by their seed: { target: { x, y, z } }, the shape Walker reads players in. */
export const CROWD = new Map()

/** Where you stand, as Walker last put you; `known` once you've stood anywhere; `boat` while rowing, `swim` while swimming. */
export const VISITOR = { x: 0, y: 0, z: 0, known: false, boat: false, swim: false }
