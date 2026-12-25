/**
 * @file components/status/statusLook.js
 * @description How somebody's status is drawn: the name under it and how much of its ring is left.
 * Shared by the strip over the feed and the sheet that opens from it, so the two never show one
 * person two ways.
 */

import { shortAddress } from '@/lib/address'

export const displayName = (status) => status.display_name || (status.username ? `@${status.username}` : shortAddress(status.wallet_address))

/** Share of the status's lifetime still left, 0–1; a status that never clears stays full. */
export const remainingShare = (status, now) => {
  if (!status?.expires_at || !status.period_hours) return 1
  const left = status.expires_at * 1000 - now
  return Math.min(1, Math.max(0, left / (status.period_hours * 3600_000)))
}
