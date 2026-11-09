import { readLaunchRecord } from '@/lib/launchpad/market'
import { markChainLaunched } from '@/lib/launchpad/launches'

/** Rechecks waiting chains without ever downgrading a previously confirmed launch. */
export function createLaunchSync({ readRecord = readLaunchRecord, saveChain = markChainLaunched, now = Date.now } = {}) {
  const checks = new Map()
  const interval = 30_000

  return async function syncLaunchChains(launch) {
    const waiting = launch.chains.filter((chain) => chain.status === 'waiting')
    if (!waiting.length) return false
    const key = `${launch.factory}:${launch.token}`.toLowerCase()
    const previous = checks.get(key)
    if (previous?.pending) return previous.pending
    if (previous && now() - previous.checkedAt < interval) return false

    // Bound the cache, but keep active checks so concurrent requests share their work.
    for (const [cachedKey, check] of checks) {
      if (!check.pending && (now() - check.checkedAt >= interval || checks.size >= 500)) checks.delete(cachedKey)
    }
    const check = { checkedAt: now(), pending: null }
    check.pending = Promise.all(waiting.map(async (chain) => {
      try {
        const record = await readRecord(chain.chainKey, launch.token, launch.factory)
        if (!record || record.creator.toLowerCase() !== launch.creator.toLowerCase() || BigInt(record.createdAt) <= 0n) return false
        await saveChain(launch.token, chain.chainId, record)
        return true
      } catch (error) {
        console.error('[launchpad chain sync]', chain.chainKey, error.message)
        return false
      }
    })).then((results) => results.some(Boolean))
    checks.set(key, check)
    try {
      return await check.pending
    } finally {
      check.pending = null
      check.checkedAt = now()
    }
  }
}

export const syncLaunchChains = createLaunchSync()
