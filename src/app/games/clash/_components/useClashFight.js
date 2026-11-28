'use client'

import { useEffect, useRef, useState } from 'react'

const LIVE_POLL_MS = 1500
const RETRY_MS = 4000

/**
 * One fight's events as the server reveals them. Polls with ?after= while the fight is live, so each
 * tape chunk is downloaded once; stops when the final has been shown. `offsetRef` holds the server
 * clock minus this one, for keeping a live broadcast in step.
 */
export default function useClashFight(id) {
  const [fight, setFight] = useState(null)
  const [error, setError] = useState(null)
  const offsetRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    let timer = null
    let lastSeq = -1
    let events = []
    const load = async () => {
      try {
        const response = await fetch(`/api/v1/clash/${id}?after=${lastSeq}`, { cache: 'no-store' })
        const data = await response.json().catch(() => ({}))
        if (!response.ok || !data.success) throw Object.assign(new Error(data.error || 'This fight could not be loaded'), { status: response.status })
        if (cancelled) return
        offsetRef.current = data.fight.now - Date.now()
        const fresh = data.fight.events.length > 0
        if (fresh) {
          events = [...events, ...data.fight.events]
          lastSeq = events.at(-1).seq
        }
        setError(null)
        // Keep the first poll's side objects: everything downstream is memoised on them
        setFight((current) =>
          current && !fresh && current.live === data.fight.live ? current : { ...data.fight, home: current?.home ?? data.fight.home, away: current?.away ?? data.fight.away, events },
        )
        if (data.fight.live) timer = setTimeout(load, LIVE_POLL_MS)
      } catch (failure) {
        if (cancelled) return
        setError(failure)
        if (failure.status !== 404) timer = setTimeout(load, RETRY_MS)
      }
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id])

  return { fight, error, offsetRef }
}
