/**
 * @file components/status/statusLook.js
 * @description How somebody's status is drawn: the name over it, how much of its ring is left and
 * the colour it wears. Shared by the strip over the feed and the sheet that opens from it, so the
 * two never show one person two ways.
 */

import { shortAddress } from '@/lib/address'
import { badgeFor } from '@/lib/roles'

export const displayName = (status) => status.display_name || (status.username ? `@${status.username}` : shortAddress(status.wallet_address))

/** Share of the status's lifetime still left, 0–1; a status that never clears stays full. */
export const remainingShare = (status, now) => {
  if (!status?.expires_at || !status.period_hours) return 1
  const left = status.expires_at * 1000 - now
  return Math.min(1, Math.max(0, left / (status.period_hours * 3600_000)))
}

/** Hands the colour of the checkmark a profile wears to the bubble and ring drawn inside. Without
    a checkmark there is nothing to hand over, and both keep the stylesheet's own colours. */
export const badgeStyle = (profile) => {
  const badge = badgeFor(profile)
  return badge ? { '--badge-color': `var(--checkmark-${badge.color})` } : undefined
}
