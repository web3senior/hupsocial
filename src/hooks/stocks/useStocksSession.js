'use client'

/**
 * @file hooks/stocks/useStocksSession.js
 * @description The signed-in wallet for Stock Baskets, and a fetch that carries its session.
 * One chat-session signature serves every Hup surface; this only names what the wallet is told
 * it is signing in to.
 */

import { useCallback, useState, useSyncExternalStore } from 'react'
import { useChainId, useSignMessage } from 'wagmi'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { clearChatToken, ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'
import { openConnect } from '@/lib/connectDialog'

/** A JSON request to the baskets API. Throws with `status` and `unmet` on failure. */
export async function stocksRequest(url, session, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) },
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) {
    const error = new Error(json?.error || 'The request failed')
    error.status = response.status
    error.unmet = json?.unmet
    throw error
  }
  return json.data
}

/**
 * @param {string} [purpose] What the wallet is told it is signing in to (lib/chatSignature.js);
 *   Tokenize reuses this hook with 'tokenize'.
 */
export function useStocksSession(purpose = 'stocks') {
  const { address, isConnected } = useEvmWallet()
  const wallet = isConnected && address ? address.toLowerCase() : null
  const chainId = useChainId()
  const { signMessageAsync } = useSignMessage()
  const [memory, setMemory] = useState(null)
  const [signingIn, setSigningIn] = useState(false)
  const stored = useSyncExternalStore(subscribeChatToken, () => readChatToken(wallet), () => null)
  const session = stored || (memory?.wallet === wallet ? memory.token : null)

  const signIn = useCallback(async () => {
    if (!wallet) {
      openConnect()
      return null
    }
    setSigningIn(true)
    try {
      const token = await ensureChatSession(wallet, signMessageAsync, chainId, purpose)
      setMemory({ wallet, token })
      return token
    } finally {
      setSigningIn(false)
    }
  }, [wallet, signMessageAsync, chainId, purpose])

  const request = useCallback(
    async (url, init) => {
      try {
        return await stocksRequest(url, session, init)
      } catch (error) {
        if (error.status === 401 && wallet) {
          clearChatToken(wallet)
          setMemory(null)
        }
        throw error
      }
    },
    [session, wallet],
  )

  return { wallet, address, session, signingIn, signIn, request }
}
