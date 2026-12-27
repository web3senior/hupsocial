'use client'

import { useState } from 'react'
import { useConnection, useSignMessage } from 'wagmi'
import { featuredAchievementMessage } from '@/lib/achievements'
import { isEvmAddress, sameAddress } from '@/lib/address'
import { requestAuthNonce, setFeaturedAchievement } from '@/lib/api'
import { serverNow } from '@/lib/serverClock'

/**
 * Choosing the achievement shown beside a name. The wallet signs the choice, so only the wallet
 * itself can make it, and only for itself.
 * @param {string|null} wallet The wallet whose achievements are on screen.
 * @param {(featured: {id: string, scope: string}|null) => void} [onSaved]
 * @returns {{canFeature: boolean, busy: boolean, error: string|null, feature: Function, reset: Function}}
 *   `feature(award)` asks for the signature and saves; `feature(null)` takes the mark away.
 */
export default function useFeatureAchievement(wallet, onSaved) {
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const canFeature = isEvmAddress(wallet) && sameAddress(address, wallet)

  const feature = async (award) => {
    if (!canFeature || busy) return
    setBusy(true)
    setError(null)
    try {
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Could not get a nonce')
      const claim = { address, achievementId: award?.id ?? null, scope: award?.scope ?? '', nonce, issuedAt: serverNow(), chainId }
      const signature = await signMessageAsync({ message: featuredAchievementMessage(claim) })
      const { featured } = await setFeaturedAchievement({ ...claim, signature })
      onSaved?.(featured)
    } catch (err) {
      setError(err.shortMessage || err.message || 'Could not feature achievement')
    } finally {
      setBusy(false)
    }
  }

  return { canFeature, busy, error, feature, reset: () => setError(null) }
}
