/**
 * @file lib/launchpad/recordLaunch.js
 * @description Tells Hup about a launch whose transaction just confirmed. The server checks the
 * factory's record, and the RPC it reads can trail the wallet's by a block or two, so "no record
 * yet" and passing failures are tried again for about half a minute before giving up. Every other
 * refusal (a ticker already taken, params Hup does not list) is final and thrown at once.
 * cidex's launchpad-launches worker lists anything this still misses, without the description and
 * picture, which only the browser has.
 */

// Waits between attempts, in ms: five tries over about 30 seconds
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Whether a failed POST is worth repeating: the chain or the app may simply not be ready yet. */
function isPassing(status, message = '') {
  if (status === 409) return /no record of this launch yet/i.test(message)
  return status === 0 || status === 408 || status === 429 || status >= 500
}

/**
 * @param {{token: string, creator: string, params: object, description?: string, imageUrl?: string}} body
 * @returns {Promise<object>} The server's answer: the token and each chain's status.
 */
export async function recordLaunch(body, { backoff = BACKOFF_MS, wait = sleep } = {}) {
  let lastError
  for (let attempt = 0; attempt <= backoff.length; attempt++) {
    if (attempt > 0) await wait(backoff[attempt - 1])
    let status = 0
    let json = null
    try {
      const response = await fetch('/api/v1/launchpad', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      status = response.status
      json = await response.json().catch(() => null)
    } catch (error) {
      lastError = error
      continue
    }
    if (json?.success) return json.data
    lastError = new Error(json?.error || `The launchpad answered ${status}`)
    if (!isPassing(status, json?.error)) throw lastError
  }
  throw lastError
}
