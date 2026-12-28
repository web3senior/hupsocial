/**
 * @file lib/briefCache.js
 * @description Answers that are the same for everyone, kept in memory for a moment. One process
 * serves the whole site (deploy/README.md), so one copy reaches every reader: the first request
 * builds the answer, and whoever asks the same thing while it is being built or kept shares it.
 */

/**
 * @param {Object} options
 * @param {number} options.ttlMs How long an answer is handed out.
 * @param {number} options.maxEntries Answers held at once; past that the oldest goes.
 * @param {number} options.maxLength Longest body worth keeping, in characters.
 * @returns {(key: string, build: () => Promise<{ status: number, body: string }>) => Promise<Object>}
 *   Reads the answer for `key`, building it when there is none: whatever `build` resolved to. Only
 *   a 200 is kept.
 */
export function createBriefCache({ ttlMs, maxEntries, maxLength }) {
  const entries = new Map()

  return (key, build) => {
    const now = Date.now()
    const held = entries.get(key)
    if (held && held.expiresAt > now) return held.answer

    for (const [heldKey, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(heldKey)
    }
    if (entries.size >= maxEntries) entries.delete(entries.keys().next().value)

    // Timed from the start too: should this build hang, the next reader past that point starts
    // another instead of everyone waiting on this one
    const entry = { answer: build(), expiresAt: now + ttlMs }
    entries.set(key, entry)

    const settle = (answer) => {
      if (answer?.status === 200 && answer.body.length <= maxLength) entry.expiresAt = Date.now() + ttlMs
      else if (entries.get(key) === entry) entries.delete(key)
    }
    entry.answer.then(settle, () => settle(null))

    return entry.answer
  }
}
