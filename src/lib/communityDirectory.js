/**
 * Indexed community rows this tab has already shown (directory tiles, a detail page), so opening
 * a community paints its real page from the loading state instead of a spinner while the server
 * renders. Module scope: it lives for the SPA session, and the server render that follows
 * replaces anything stale within the same navigation.
 */
const rows = new Map()

const keyOf = (networkId, communityId) => `${networkId}:${communityId}`

/** @param {object} row An indexed /api/v1/networks/communities row. */
export function rememberCommunity(row) {
  if (row?.network_id == null || row?.id == null) return
  rows.set(keyOf(row.network_id, row.id), row)
}

/**
 * @param {string|number} networkId
 * @param {string|number} communityId
 * @returns {object|null}
 */
export const lookupCommunity = (networkId, communityId) => rows.get(keyOf(networkId, communityId)) ?? null
