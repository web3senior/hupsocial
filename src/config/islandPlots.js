/**
 * @file config/islandPlots.js
 * @description Mini islands on Hup Island and what they cost. Each mini island is one plot: where
 * it stands comes from the map's shape (components/island/terrain.js), numbered once for good; this
 * file prices them by tier.
 * Sold offchain for now (lib/islandShop.js): paid in a network's coin at the USD price below,
 * recorded in Hup's database, ready to become NFTs on the same numbers later.
 */

import { PLOTS, PLOT_RADIUS } from '@/components/island/terrain'

export { PLOTS, PLOT_RADIUS }

/** Mini island tiers: name, USD price and the line the island panel shows. */
export const PLOT_TIERS = {
  lagoon: { name: 'Lagoon island', priceUsd: 25, blurb: 'A mini island of your own in the inner ring, one bridge from the main beach.' },
  reef: { name: 'Reef island', priceUsd: 15, blurb: 'A mini island of your own in the outer ring, out past the Lagoon.' },
}

/** One plot by number, or null. */
export const findPlot = (id) => PLOTS[Number(id) - 1] ?? null

/** A plot's USD price. */
export const plotPrice = (plot) => PLOT_TIERS[plot.tier].priceUsd

/** Most plots one wallet may buy in one order. */
export const MAX_PLOTS_PER_ORDER = 5

/** Longest plot name, in characters. */
export const PLOT_NAME_MAX = 32

/** Most objects one plot holds. */
export const MAX_PLOT_OBJECTS = 40

/**
 * The biggest sound an island owner may upload, in MB: room for a long mix, not only a loop. The
 * upload route (api/ipfs/presign) allows it for an audio file from a wallet that owns an island.
 */
export const ISLAND_SOUND_MAX_MB = 250
