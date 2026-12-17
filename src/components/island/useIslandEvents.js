/**
 * @file components/island/useIslandEvents.js
 * @description Island events, browser side (lib/islandEvents.js): every event that hasn't ended,
 * which are on now, hosting one, calling yours off and saying you're going. Signed in with the
 * same chat token as digging (useIslandDig); `signIn` is digging's.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { getJson, useChatToken } from './useIslandDig'

const URL_BASE = '/api/v1/islands/events'
const REFRESH_MS = 30_000
const TICK_MS = 15_000

/**
 * @param {string|undefined} address the connected wallet
 * @param {() => Promise<string>} signIn digging's sign-in
 */
export default function useIslandEvents(address, signIn) {
  const token = useChatToken(address)
  const { data, error, mutate } = useSWR([URL_BASE, token], getJson, { refreshInterval: REFRESH_MS, keepPreviousData: true })
  // The minute moves on between reads: events start and end on time
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const tick = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), TICK_MS)
    return () => window.clearInterval(tick)
  }, [])

  const post = useCallback(
    async (body) => {
      const auth = token || (await signIn())
      const response = await fetch(URL_BASE, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'That did not work')
      await mutate()
      return result.data
    },
    [token, signIn, mutate],
  )

  const events = useMemo(() => (data?.events ?? []).filter((event) => event.endsAt > nowSec), [data, nowSec])
  const live = useMemo(() => events.filter((event) => event.startsAt <= nowSec), [events, nowSec])

  return {
    events,
    live,
    nowSec,
    loaded: Boolean(data),
    error,
    signedIn: Boolean(token),
    create: (event) => post({ action: 'create', ...event }),
    cancel: (id) => post({ action: 'cancel', id }),
    rsvp: (id, going) => post({ action: 'rsvp', id, going }),
    refresh: mutate,
  }
}
