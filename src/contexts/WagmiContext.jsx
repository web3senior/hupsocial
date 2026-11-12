'use client'

import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { config } from './../config/wagmi'
import { announceUpProvider } from '@/lib/upProviderClient'
import { watchLuksoProvider } from '@/lib/luksoConnector'
import { watchStaleConnection } from '@/lib/staleConnection'
import SolanaWalletBootstrap from '@/components/SolanaWalletBootstrap'

const queryClient = new QueryClient()

export default function WagmiContext({ children }) {
  // Inside a LUKSO Grid frame this connects to the host and surfaces the visitor's Universal
  // Profile as a discovered wagmi connector; everywhere else it is a no-op
  useEffect(() => {
    announceUpProvider()
  }, [])

  // A wallet an in-app browser injects as window.lukso, announcing nothing for wagmi to discover
  useEffect(() => watchLuksoProvider(config), [])

  // A remembered session whose wallet never came back, which would fail on the first transaction
  useEffect(() => watchStaleConnection(config), [])

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {/* The Solana wallet lives beside wagmi, not inside it — see stores/useSolanaWalletStore */}
        <SolanaWalletBootstrap />
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  )
}
