/**
 * @file components/island/useIslandDig.js
 * @description Treasure digging, browser side: today's dig spots (refreshed every few seconds, so a
 * spot someone else digs goes dark for everyone), your digs, shovel, coins, finds, private spots
 * and hidden chest, the dig itself (started, then finished once your shovel's time is up; the
 * server times it), trades at the trading post, food and water (`refill`), and the leaderboard. Signed in with the chat
 * sign-in token (the same one-time signature that shows your name on the island); `signIn()` asks.
 * `useDigHistory` is your own dig log, for the Treasure dialog's History tab.
 */

import { useCallback, useSyncExternalStore } from 'react'
import useSWR, { mutate as revalidate } from 'swr'
import { ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'

const STATE_URL = '/api/v1/islands/dig'
const BOARD_URL = '/api/v1/islands/leaderboard'
const HISTORY_URL = '/api/v1/islands/dig?log=1'
const REFRESH_MS = 8000

/** The connected wallet's chat sign-in token, kept in step with sign-ins and sign-outs. */
export const useChatToken = (address) =>
  useSyncExternalStore(
    subscribeChatToken,
    () => (address ? readChatToken(address) : null),
    () => null,
  )

export const getJson = async ([url, token]) => {
  const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' })
  const result = await response.json()
  if (!result.success) throw new Error(result.error || 'Could not load that')
  return result.data
}

/**
 * @param {string|undefined} address the connected wallet, if any
 */
export default function useIslandDig(address, signMessageAsync, chainId) {
  const token = useChatToken(address)
  const { data, mutate } = useSWR([STATE_URL, token], getJson, { refreshInterval: REFRESH_MS, revalidateOnFocus: true, keepPreviousData: true })
  const { data: board, mutate: refreshBoard } = useSWR([BOARD_URL, token], getJson, { refreshInterval: 60_000, keepPreviousData: true })

  /** One signature, so digs (and your name on the island) are yours. */
  const signIn = useCallback(async () => {
    if (!address) throw new Error('Connect a wallet to dig')
    return ensureChatSession(address, signMessageAsync, chainId)
  }, [address, signMessageAsync, chainId])

  const post = useCallback(
    async (url, body) => {
      const auth = token || (await signIn())
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) })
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

  /** Starts digging `spot`; resolves with how long the dig takes (ms). */
  const startDig = useCallback(
    async (spot) => {
      try {
        return await post(STATE_URL, { spot, action: 'start' })
      } catch (error) {
        // Someone beat you to it (or the day rolled over): show the island as it is now
        mutate()
        throw error
      }
    },
    [post, mutate],
  )

  /** Finishes the dig at `spot`; resolves with the haul and your new counts. */
  const finishDig = useCallback(
    async (spot) => {
      try {
        const result = await post(STATE_URL, { spot, action: 'finish' })
        mutate((current) => ({ ...(current || {}), spots: result.spots, me: result.me, season: result.season }), { revalidate: false })
        refreshBoard()
        // The History tab, if it has loaded, gets this dig too
        revalidate([HISTORY_URL, token])
        return result
      } catch (error) {
        mutate()
        throw error
      }
    },
    [post, mutate, refreshBoard, token],
  )

  /** Makes a trade at the trading post; resolves with your new counts. */
  const trade = useCallback(
    async (tradeId, item) => {
      const me = await post('/api/v1/islands/trade', { trade: tradeId, item })
      mutate((current) => ({ ...(current || {}), me }), { revalidate: false })
      refreshBoard()
      return me
    },
    [post, mutate, refreshBoard],
  )

  /** Food or water from the island (config/islandNeeds.js): 'drink' at the water, 'coconut' at a palm. */
  const refill = useCallback(
    async (source) => {
      const me = await post(STATE_URL, { action: source })
      mutate((current) => ({ ...(current || {}), me }), { revalidate: false })
      return me
    },
    [post, mutate],
  )

  const refresh = useCallback(() => {
    mutate()
    refreshBoard()
  }, [mutate, refreshBoard])

  return { spots: data?.spots ?? [], me: data?.me ?? null, season: data?.season ?? null, board: board ?? null, signedIn: Boolean(token), signIn, startDig, finishDig, trade, refill, refresh }
}

/**
 * Your own dig log, newest first (the last 50): fetched while `open` (the History tab is showing),
 * and again after each dig. `entries` is null until it loads, and stays null when signed out.
 * @param {string|undefined} address the connected wallet, if any
 * @param {boolean} open whether the history is on screen
 */
export function useDigHistory(address, open) {
  const token = useChatToken(address)
  const { data, error } = useSWR(open && token ? [HISTORY_URL, token] : null, getJson, { keepPreviousData: true })
  return { entries: data?.entries ?? null, error: error ?? null, signedIn: Boolean(token) }
}
