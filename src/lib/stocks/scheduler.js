/**
 * @file lib/stocks/scheduler.js
 * @description Watches live baskets for drift. Server-only, started by instrumentation.js.
 *
 * Each live basket is checked once per cadence period (daily, weekly or monthly, from its brief):
 * holdings are read from the chain, drift is measured against the targets, and when a holding has
 * moved past the owner's band or over their cap the basket is flagged (needs_rebalance), which its
 * page and card show. No notification is sent. Nothing trades on its own — a rebalance is always a
 * plan the owner opens and approves.
 */

import { listDueBaskets, saveDriftCheck } from '@/lib/stocks/baskets'
import { readHoldings } from '@/lib/stocks/holdings'

const TICK_MS = 15 * 60_000
const FIRST_TICK_MS = 60_000
const BASKETS_PER_TICK = 25

let isTicking = false

/** One pass over the due baskets. One basket's failure never holds up the rest. */
export const runDriftChecks = async () => {
  let checked = 0
  for (const basket of await listDueBaskets(BASKETS_PER_TICK)) {
    try {
      const position = await readHoldings(basket)
      const { drift, stale, totalUsd } = position
      // An unread balance would fake a drift; an empty basket has nothing to drift
      if (stale || totalUsd <= 0) {
        await saveDriftCheck(basket, { driftBps: basket.driftBps ?? 0, needsRebalance: false })
        continue
      }
      await saveDriftCheck(basket, { driftBps: drift.maxDriftBps, needsRebalance: drift.needsRebalance })
      checked += 1
    } catch (error) {
      console.error('[stocks] drift check failed:', basket.id, error.message)
    }
  }
  return checked
}

const tick = async () => {
  if (isTicking) return
  isTicking = true
  try {
    const checked = await runDriftChecks()
    if (checked) console.info(`[stocks] checked ${checked} basket(s) for drift`)
  } catch (error) {
    console.error('[stocks] drift tick failed:', error.message)
  } finally {
    isTicking = false
  }
}

/** Starts the timer once per process, surviving dev hot reloads. */
export const startBasketScheduler = () => {
  if (globalThis.__hupBasketScheduler) return
  const first = setTimeout(tick, FIRST_TICK_MS)
  const every = setInterval(tick, TICK_MS)
  first.unref?.()
  every.unref?.()
  globalThis.__hupBasketScheduler = { first, every }
}
