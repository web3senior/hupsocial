/**
 * @file components/island/useIslandTv.js
 * @description One island's TV, browser side (lib/islandTv.js): whether it has one, the playlist
 * and what's on, the owner's remote and reporting a video. Signed in with the same chat token as
 * digging (useIslandDig); `signIn` is digging's. `clock()` says where playback is right now, worked
 * out locally from the last answer, so the playlist moves on between reads.
 */

import { useCallback } from 'react'
import useSWR from 'swr'
import { tvNow } from '@/config/islandTv'
import { getJson, useChatToken } from './useIslandDig'

const URL_BASE = '/api/v1/islands/tv'
const REFRESH_MS = 10_000

// Each answer stamped with when it arrived, so its offsets can be carried forward
const fetchTv = async (key) => ({ ...(await getJson(key)), receivedAt: Date.now() })

/**
 * @param {number|null} plot the island, or null for none
 * @param {string|undefined} address the connected wallet
 * @param {() => Promise<string>} signIn digging's sign-in
 */
export default function useIslandTv(plot, address, signIn) {
  const token = useChatToken(address)
  const { data, error, mutate } = useSWR(plot ? [`${URL_BASE}?plot=${plot}`, token] : null, fetchTv, { refreshInterval: REFRESH_MS, keepPreviousData: true })

  const post = useCallback(
    async (body) => {
      const auth = token || (await signIn())
      const response = await fetch(URL_BASE, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify({ plot, ...body }) })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'That did not work')
      return result.data
    },
    [token, signIn, plot],
  )

  /** Works the owner's remote: `action` with its fields; the answer is the TV as it now stands. */
  const control = useCallback(
    async (action, fields = {}) => {
      const next = await post({ action, ...fields })
      await mutate({ ...next, receivedAt: Date.now() }, { revalidate: false })
      return next
    },
    [post, mutate],
  )

  const report = useCallback((video) => post({ action: 'report', video }), [post])

  /** Where playback is now: `{ index, video, offset, playing }`, or null with nothing on. */
  const clock = useCallback(() => {
    if (!data?.now || !data.playlist?.length) return null
    const { index, offset, playing } = data.now
    const local = { playlist: data.playlist, idx: index, startedMs: data.receivedAt - offset * 1000, pausedAt: playing ? null : offset }
    return tvNow(local, Date.now())
  }, [data])

  return { tv: data ?? null, error, loading: Boolean(plot) && !data && !error, signedIn: Boolean(token), control, report, clock, refresh: mutate }
}
