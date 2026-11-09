'use client'

import useSWR from 'swr'
import { getAddress, isAddress, zeroAddress } from 'viem'
import { LAUNCH_CHAINS, LAUNCH_CHAIN_KEYS } from '@/config/launchpadChains'
import { VAULT_DEFAULTS } from '@/config/vaults'
import { launchPair } from '@/lib/launchpad/pairs'
import { publicClient } from '@/lib/launchpad/market'
import { poolKey, poolIdOfKey } from '@/lib/launchpad/protocol'
import { stateViewAbi } from '@/lib/launchpad/abis'
import { readVaultToken } from '@/lib/vaultToken'

export function useVaultCoin(rawToken, rawChain, settings = {}, buyback = false) {
  const token = isAddress(rawToken ?? '') && rawToken.toLowerCase() !== zeroAddress ? getAddress(rawToken) : null
  const { data: launch, isLoading: launchLoading, error: launchError, mutate: retryLaunch } = useSWR(token ? ['vault-launch', token] : null, async () => {
    const response = await fetch(`/api/v1/launchpad/${token}`)
    if (response.status === 404) return null
    const body = await response.json().catch(() => null)
    if (!response.ok || !body?.success) throw new Error('Could not check the Hup launch registry. Retry before opening this vault.')
    return body.data
  }, { shouldRetryOnError: false, refreshInterval: 20_000 })
  const live = launch ? LAUNCH_CHAIN_KEYS.filter((key) => launch.chains?.some((chain) => chain.chainKey === key && chain.status === 'launched')) : []
  const chainKey = LAUNCH_CHAIN_KEYS.includes(rawChain) ? rawChain : (live[0] ?? LAUNCH_CHAIN_KEYS[0])
  const isHup = live.includes(chainKey)
  const network = LAUNCH_CHAINS[chainKey]
  const positionTokenId = isHup ? launch?.chains?.find((chain) => chain.chainKey === chainKey)?.positionTokenId ?? null : null
  const { data, error, isLoading, mutate: retryToken } = useSWR(token && !launchLoading && !launchError ? ['vault-token', token, chainKey, isHup, settings, buyback] : null, async () => {
    const client = publicClient(chainKey)
    const coin = await readVaultToken(client, token)
    // Directory links carry the exact vault configuration, including custom rewards for Hup tokens.
    const directoryQuote = !buyback && settings.vault && settings.quote
    const quote = directoryQuote || (isHup ? launchPair(launch, chainKey)?.address : (settings.quote || zeroAddress))
    if (!isAddress(quote ?? '')) throw new Error('Enter a valid reward or quote currency address.')
    if (quote.toLowerCase() === token.toLowerCase()) throw new Error('Choose a reward or quote currency different from the staked token. The token itself is already included as a reward.')
    const pair = await readVaultToken(client, getAddress(quote), network.chain.nativeCurrency)
    let key = null
    const maxImpactBps = VAULT_DEFAULTS.buybackImpactBps
    let poolError = null
    if (buyback) {
      try {
        // A run caps its spend by the coin's locked launch curve, which only Hup launch pools have
        if (!isHup) throw new Error('Buyback vaults run only on Hup launch pools, and this coin is not live on Hup on this chain.')
        key = poolKey(token, pair.address, launch.factory)
        const id = poolIdOfKey(key)
        const [slot, liquidity] = await Promise.all([
          client.readContract({ address: network.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [id] }),
          client.readContract({ address: network.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [id] }),
        ])
        if (slot[0] === 0n || liquidity === 0n) throw new Error('This pool is not initialized or has no active liquidity.')
      } catch (failure) {
        poolError = failure.shortMessage || failure.message
      }
    }
    return { coin, pair, key, maxImpactBps, poolError }
  }, { shouldRetryOnError: false })
  return { token, launch: isHup ? launch : null, isLoading: launchLoading || isLoading, live: LAUNCH_CHAIN_KEYS, chainKey, positionTokenId, ...data, error: launchError?.message || (rawChain && !LAUNCH_CHAIN_KEYS.includes(rawChain) ? 'Unsupported network. Choose one of the configured networks.' : null) || error?.shortMessage || error?.message, retry: () => Promise.all([retryLaunch(), retryToken()]) }
}
