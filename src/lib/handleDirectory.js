import { usernameKey } from '@/lib/username'

/**
 * Handles this tab has already seen resolved to a wallet, so a click on `/@alice` can paint
 * Alice's profile straight away instead of waiting for the server to look the handle up.
 *
 * Filled from every profile read and every post row that carries a username. Module scope on
 * purpose: it lives as long as the SPA session, which is exactly as long as the profile and feed
 * caches it fronts. A stale entry can only cost one wrong frame — the route's server render
 * resolves the handle for real and replaces the loading state.
 */
const wallets = new Map()

/**
 * @param {string} username The handle, in any case, with or without `@`.
 * @param {string} wallet The wallet address it belongs to.
 */
export function rememberHandle(username, wallet) {
  if (!username || !wallet) return
  const key = usernameKey(username)
  if (key) wallets.set(key, wallet)
}

/**
 * @param {string} key A folded handle key, as `readHandleSegment` returns it.
 * @returns {string|null} The wallet, when this session has seen the handle.
 */
export const lookupHandle = (key) => (key ? wallets.get(key) ?? null : null)
