/**
 * @file config/vaults.js
 * @description The settings the app makes Hup staking and buyback vaults with
 * (src/contracts/v2/Extensions). Each vault fixes its own at creation, so changing a default here
 * points the app at a different vault, never changes one that exists.
 */

export const VAULT_DEFAULTS = {
  // Rewards that arrive stream out over a week, so staking just before they land earns little
  rewardPeriodSeconds: 7 * 24 * 3600,
  // One buyback run moves the price by at most 0.2%, the most HupBuybackVaultFactory allows on a 1% pool
  // with a 20% protocol share: pushing the price to sell a run its coins dearer then costs more than it
  // gains, even for the creator, who gets 80% of the push's fees back (2026-11-10 audit)
  buybackImpactBps: 20,
}
