'use client'

/**
 * @file hooks/useDmKey.js
 * @description The messages key this browser holds open for a wallet, kept live: an unlock or a lock
 * in Messages, in Settings or in another tab reaches every reader of it at once.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { isDmKeyRemembered, readDmKey, restoreDmKey, subscribeDmKey, syncDmKey } from '@/lib/dm/dmKeyStore'
import { clearMasterV2 } from '@/lib/keyVaultV2'

/**
 * @param {string|null} address
 * @returns {{dmKey: string|null, isOpening: boolean}} `dmKey` is null while messages are locked;
 *   `isOpening` while this browser's own copy is being opened, which asks for nothing.
 */
export default function useDmKey(address) {
  const wallet = address ? address.toLowerCase() : null

  const subscribe = useCallback(
    (onChange) => {
      if (!wallet) return () => {}
      const unsubscribe = subscribeDmKey((changed, { lockedElsewhere }) => {
        // Locked in another tab: the vault this tab may hold open would open messages right back up
        if (lockedElsewhere) clearMasterV2()
        if (changed !== wallet) return
        onChange()
        // Opened in another tab: this one opens them from the copy on the device
        if (!lockedElsewhere) restoreDmKey(wallet)
      })
      // A tab that slept through a lock hears no event for it
      const onWake = () => {
        if (document.visibilityState !== 'visible') return
        syncDmKey(wallet)
        restoreDmKey(wallet)
      }
      window.addEventListener('pageshow', onWake)
      document.addEventListener('visibilitychange', onWake)
      return () => {
        unsubscribe()
        window.removeEventListener('pageshow', onWake)
        document.removeEventListener('visibilitychange', onWake)
      }
    },
    [wallet]
  )
  const dmKey = useSyncExternalStore(
    subscribe,
    () => readDmKey(wallet),
    () => null
  )

  // A new tab opens messages from the copy an earlier unlock left on this device
  const [triedFor, setTriedFor] = useState(null)
  useEffect(() => {
    if (!wallet || dmKey) return undefined
    let cancelled = false
    restoreDmKey(wallet).finally(() => {
      if (!cancelled) setTriedFor(wallet)
    })
    return () => {
      cancelled = true
    }
  }, [wallet, dmKey])

  return { dmKey, isOpening: Boolean(wallet) && !dmKey && triedFor !== wallet && isDmKeyRemembered(wallet) }
}
