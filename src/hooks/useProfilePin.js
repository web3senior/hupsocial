'use client'

import { useRef, useState } from 'react'
import { useSignMessage } from 'wagmi'
import bs58 from 'bs58'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useSolanaWallet } from '@/hooks/useSolanaWallet'
import { requestAuthNonce } from '@/lib/api'
import { serverNow } from '@/lib/serverClock'
import { normalizeAddress, sameAddress } from '@/lib/address'
import { profilePinMessage } from '@/lib/profilePin'
import { toast } from '@/components/NextToast'

export function useProfilePin(wallet, feed) {
  const { address, kind, chain } = useActiveWallet()
  const { signMessageAsync } = useSignMessage()
  const solana = useSolanaWallet()
  const pending = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const owner = normalizeAddress(address)
  if (!sameAddress(wallet, owner)) return null

  const toggle = async (item) => {
    if (pending.current || !sameAddress(owner, item.wallet_address)) return
    pending.current = true
    setIsSaving(true)
    try {
      const nonce = await requestAuthNonce(owner)
      if (!nonce) throw new Error('Could not start wallet verification')
      const pinned = feed.pinnedPostKey !== `${item.network_id}:${item.id}`
      const claim = {
        address: owner, networkId: item.network_id, postId: item.id, pinned,
        nonce, issuedAt: serverNow(), chainId: chain?.id,
      }
      const message = profilePinMessage(claim)
      let signature
      if (kind === 'solana') {
        const signer = solana.getSigner()
        const feature = signer?.wallet.features?.['solana:signMessage']
        if (!feature) throw new Error('This wallet does not support message signing')
        if (!sameAddress(signer.account.address, owner)) throw new Error('Wallet changed. Please try again.')
        const [signed] = await feature.signMessage({ account: signer.account, message: new TextEncoder().encode(message) })
        signature = bs58.encode(signed.signature)
      } else {
        signature = await signMessageAsync({ account: owner, message })
      }
      const response = await fetch('/api/v1/users/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...claim, signature }),
      })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not update your pinned post')
      feed.refresh()
      toast(pinned ? 'Pinned to your profile' : 'Post unpinned', 'success')
    } catch (error) {
      const message = error.shortMessage || error.message
      if (!/rejected|denied/i.test(message)) toast(message || 'Could not update your pinned post', 'error')
    } finally {
      pending.current = false
      setIsSaving(false)
    }
  }

  return { pinnedPostKey: feed.pinnedPostKey, isSaving, toggle }
}
