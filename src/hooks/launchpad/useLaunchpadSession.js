'use client'

import { useState, useSyncExternalStore } from 'react'
import { useChainId, useSignMessage } from 'wagmi'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { clearChatToken, ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'
import { openConnect } from '@/lib/connectDialog'

export async function retentionRequest(url, session, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) },
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) {
    const error = new Error(json?.error || 'Could not complete the launchpad request')
    error.status = response.status
    throw error
  }
  return json.data
}

export function useLaunchpadSession() {
  const { address, isConnected } = useEvmWallet()
  const wallet = isConnected && address ? address.toLowerCase() : null
  const chainId = useChainId()
  const { signMessageAsync } = useSignMessage()
  const [memory, setMemory] = useState(null)
  const [signingIn, setSigningIn] = useState(false)
  const stored = useSyncExternalStore(subscribeChatToken, () => readChatToken(wallet), () => null)
  const session = stored || (memory?.wallet === wallet ? memory.token : null)

  const signIn = async () => {
    if (!wallet) return openConnect()
    setSigningIn(true)
    try {
      const token = await ensureChatSession(wallet, signMessageAsync, chainId, 'launchpad')
      setMemory({ wallet, token })
      return token
    } finally {
      setSigningIn(false)
    }
  }

  const request = async (url, init) => {
    try {
      return await retentionRequest(url, session, init)
    } catch (error) {
      if (error.status === 401) {
        clearChatToken(wallet)
        setMemory(null)
      }
      throw error
    }
  }

  return { wallet, session, signingIn, signIn, request }
}
