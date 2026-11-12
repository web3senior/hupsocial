/**
 * @file lib/dm/dmLimits.js
 * @description How much one conversation key, one IP and the whole instance may put through the
 * messages API. A conversation key costs nothing to make, so a per-key count alone is walked
 * around by rotating keys; the IP is capped across every key behind it.
 *
 * In memory on purpose, as Tunnel's relay limits were: no store to keep, and no IP is ever
 * written down. That makes the counters per instance and resets them on a deploy, so the numbers
 * bound what one instance can be made to pin in a day; they are not an exact quota.
 *
 * Pure JS, so it is unit tested on its own.
 */

const WINDOWS = [
  ['perMinute', 60_000],
  ['perDay', 86_400_000],
]

const MAX_KEYS = 20_000

/** @typedef {{perMinute?: number, perDay?: number}} Caps */

export function createLimiter() {
  // One map per window length: key -> { start, count } for the window that contains now
  const counters = new Map(WINDOWS.map(([, windowMs]) => [windowMs, new Map()]))

  const sweep = (entries, windowMs, now) => {
    for (const [key, entry] of entries) if (now - entry.start >= windowMs) entries.delete(key)
  }

  return {
    /**
     * Counts one hit against `key` unless it is already at a cap.
     * @param {string|null} key Null (an IP the proxy did not report) is never capped.
     * @param {Caps} caps
     * @returns {number} 0 when the hit was counted, otherwise the milliseconds until it would be.
     */
    hit(key, caps, now = Date.now()) {
      if (!key || !caps) return 0
      for (const [field, windowMs] of WINDOWS) {
        const max = caps[field]
        if (!(max > 0)) continue
        const entry = counters.get(windowMs).get(key)
        if (entry && now - entry.start < windowMs && entry.count >= max) return Math.max(1, entry.start + windowMs - now)
      }
      for (const [field, windowMs] of WINDOWS) {
        if (!(caps[field] > 0)) continue
        const entries = counters.get(windowMs)
        const entry = entries.get(key)
        if (!entry || now - entry.start >= windowMs) {
          entries.set(key, { start: now, count: 1 })
          if (entries.size > MAX_KEYS) sweep(entries, windowMs, now)
        } else {
          entry.count += 1
        }
      }
      return 0
    },
  }
}

// What each kind of request may cost, per conversation key and per IP
export const DM_CAPS = {
  media: { key: { perMinute: 20, perDay: 400 }, ip: { perMinute: 40, perDay: 800 }, all: { perDay: 20_000 } },
  send: { key: { perMinute: 40, perDay: 1500 }, ip: { perMinute: 80, perDay: 3000 } },
  change: { key: { perMinute: 30, perDay: 600 }, ip: { perMinute: 60, perDay: 1500 } },
  vault: { key: { perMinute: 10, perDay: 300 }, ip: { perMinute: 20, perDay: 600 } },
  request: { ip: { perMinute: 6, perDay: 150 }, all: { perDay: 20_000 } },
  keys: { ip: { perMinute: 6, perDay: 60 } },
}
