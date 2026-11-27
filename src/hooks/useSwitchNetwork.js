'use client'

import { useCallback } from 'react'
import { useSwitchChain } from 'wagmi'
import { config } from '@/config/wagmi'
import { setActiveChainId, useActiveChain } from '@/hooks/useActiveChain'
import { SOLANA_CHAINS } from '@/config/solana'

// Every chain a switcher offers: the wagmi config plus the Solana clusters, in config order
export const SWITCHABLE_CHAINS = [...config.chains, ...SOLANA_CHAINS]

/**
 * The one way to change the app's network, shared by every switcher (NetworkSelect, the footer).
 * The wallet moves first and the app follows only if it agreed; a Solana pick, or no wallet at
 * all, only stores the selection, since no EVM wallet can go there.
 * @returns {{chain: object|null, chainId: number|null, chains: object[], switchTo: (target: object, onChange?: (chainId: number) => void) => void}}
 */
export const useSwitchNetwork = () => {
  const { chain, chainId, isConnected } = useActiveChain()
  const { mutate } = useSwitchChain({ config })

  const switchTo = useCallback(
    (target, onChange) => {
      const apply = () => {
        setActiveChainId(target.id)
        onChange?.(target.id)
      }

      if (!isConnected || target.isSolana) return apply()

      mutate(
        { chainId: target.id },
        {
          onSuccess: apply,
          onError: (error) => console.error('Switch chain failed:', error),
        }
      )
    },
    [isConnected, mutate]
  )

  return { chain, chainId, chains: SWITCHABLE_CHAINS, switchTo }
}

export default useSwitchNetwork
