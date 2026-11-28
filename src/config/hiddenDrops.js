/**
 * @file config/hiddenDrops.js
 * @description Drops Hup no longer shows anywhere: not in the drops directory, not in Tokenize's
 * "Your tokens", and their own pages answer 404. A drop record and its collection contract live
 * onchain forever and cannot be deleted, so retired test drops are hidden here instead.
 *
 * Keyed by chain id, each a list of drop ids on that chain's HupDrops engine.
 */

export const HIDDEN_DROPS = {
  // LSP8 V2 test drops on the first, superseded V2 deployer (2026-11-15 and 2026-11-28)
  42: [9, 13, 14],
}

/** Whether a drop is hidden. */
export const isHiddenDrop = (chainId, dropId) => (HIDDEN_DROPS[Number(chainId)] ?? []).includes(Number(dropId))

/**
 * A SQL condition that leaves hidden drops out, over a table aliased `alias` with `network_id`
 * and `drop_id` columns. Returns '' (no condition) when nothing is hidden.
 * @returns {{ sql: string, args: number[] }}
 */
export const hiddenDropsFilter = (alias = 'd') => {
  const pairs = Object.entries(HIDDEN_DROPS).flatMap(([chainId, ids]) => ids.map((id) => [Number(chainId), Number(id)]))
  if (!pairs.length) return { sql: '', args: [] }
  return {
    sql: `(${alias}.network_id, ${alias}.drop_id) NOT IN (${pairs.map(() => '(?, ?)').join(', ')})`,
    args: pairs.flat(),
  }
}
