/**
 * @file components/island/useIslandFish.js
 * @description Fishing, browser side (lib/islandFish.js): your rod, bait, casts, creel and album,
 * the fishing season, the cast and the reel (the server picks the fish and times the bite), Trader
 * Pete's fishing trades, and the biggest catch board. Signed in with the same chat token as
 * digging (useIslandDig); `signIn` is digging's.
 */

import { useCallback } from 'react'
import useSWR from 'swr'
import { getJson, useChatToken } from './useIslandDig'

const STATE_URL = '/api/v1/islands/fish'
const BOARD_URL = '/api/v1/islands/fish?board=1'
const REFRESH_MS = 20_000

/**
 * @param {string|undefined} address the connected wallet, if any
 * @param {() => Promise<string>} signIn digging's sign-in (one signature for the island)
 * @param {{ board?: boolean }} [options] `board`: load the biggest catch board too
 */
export default function useIslandFish(address, signIn, { board: wantBoard = false } = {}) {
  const token = useChatToken(address)
  const { data, mutate } = useSWR([STATE_URL, token], getJson, { refreshInterval: REFRESH_MS, keepPreviousData: true })
  const { data: board, mutate: refreshBoard } = useSWR(wantBoard ? [BOARD_URL, token] : null, getJson, { keepPreviousData: true })

  const post = useCallback(
    async (body) => {
      const auth = token || (await signIn())
      const response = await fetch(STATE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) })
      const result = await response.json()
      if (!result.success) {
        const error = new Error(result.error || 'That did not work')
        error.status = response.status
        throw error
      }
      return result.data
    },
    [token, signIn],
  )

  /** Casts a line at `spot`; resolves with when the fish bites and how long it stays on (ms). */
  const cast = useCallback(
    async (spot) => {
      try {
        const result = await post({ action: 'cast', spot })
        mutate((current) => ({ ...(current || {}), me: result.me }), { revalidate: false })
        return result
      } catch (error) {
        mutate()
        throw error
      }
    },
    [post, mutate],
  )

  /** Reels in; resolves with `{ caught, escaped }`. */
  const reel = useCallback(async () => {
    try {
      const result = await post({ action: 'reel' })
      mutate((current) => ({ ...(current || {}), me: result.me, season: result.season }), { revalidate: false })
      if (result.caught) refreshBoard()
      return result
    } catch (error) {
      mutate()
      throw error
    }
  }, [post, mutate, refreshBoard])

  /** A fishing trade: 'sell' (one kind, or the whole creel), 'grill', 'bait' or 'rod'. */
  const trade = useCallback(
    async (action, fish) => {
      const result = await post({ action, fish })
      mutate((current) => ({ ...(current || {}), me: result.me }), { revalidate: false })
      return result
    },
    [post, mutate],
  )

  return { me: data?.me ?? null, season: data?.season ?? null, board: board ?? null, signedIn: Boolean(token), cast, reel, trade, refresh: mutate }
}
