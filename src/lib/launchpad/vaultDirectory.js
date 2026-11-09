/**
 * @file lib/launchpad/vaultDirectory.js
 * @description Every launchpad coin with a Hup buyback or staking vault, for the vaults directory.
 * A coin's vaults are CREATE2'd from its settings (lib/launchpad/feeDestination.js coinVaults), so
 * nothing needs indexing: each live chain's vault addresses are computed from the launch table and
 * confirmed with the vault factory's own `isVault`, then read for what they hold and whether the
 * creator's fees are pointed (and locked) at them. One batch of reads per chain, cached briefly.
 */

import { isAddressEqual } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { coinVaults } from '@/lib/launchpad/feeDestination'
import { listLaunches } from '@/lib/launchpad/launches'
import { publicClient } from '@/lib/launchpad/market'
import { launchPair } from '@/lib/launchpad/pairs'
import { artifacts } from '@/lib/launchpad/protocol'
import { buybackVaultFactoryAddress, stakingVaultFactoryAddress, vaultArtifacts } from '@/lib/vaults'

export const VAULT_KINDS = ['buyback', 'staking']

// Enough for every launch today; the directory is one page, sorted, not paged
const MAX_LAUNCHES = 500
const CACHE_MS = 60_000

let cache = null

/** Reads as one multicall where the chain has Multicall3, one by one where not; a failed read is undefined. */
async function readAll(client, calls) {
  if (!calls.length) return []
  if (client.chain?.contracts?.multicall3) {
    const results = await client.multicall({ contracts: calls, allowFailure: true })
    return results.map((result) => (result.status === 'success' ? result.result : undefined))
  }
  const settled = await Promise.allSettled(calls.map((call) => client.readContract(call)))
  return settled.map((result) => (result.status === 'fulfilled' ? result.value : undefined))
}

/** One chain's vaults for every coin live there: [{ token, kind, ...figures }]. */
async function readChain(chainKey, entries) {
  const client = publicClient(chainKey)
  const stakingFactory = stakingVaultFactoryAddress()
  const buybackFactory = buybackVaultFactoryAddress()

  // First pass: which vaults exist, and each factory's locker (one per factory)
  const factories = [...new Set(entries.map((entry) => entry.launch.factory))]
  const exists = await readAll(client, [
    ...entries.flatMap(({ addresses }) => [
      { address: stakingFactory, abi: vaultArtifacts.stakingVaultFactoryAbi, functionName: 'isVault', args: [addresses.staking] },
      { address: buybackFactory, abi: vaultArtifacts.buybackVaultFactoryAbi, functionName: 'isVault', args: [addresses.buyback] },
    ]),
    ...factories.map((factory) => ({ address: factory, abi: artifacts.factoryAbi, functionName: 'locker' })),
  ])
  const lockers = Object.fromEntries(factories.map((factory, i) => [factory, exists[entries.length * 2 + i]]))

  const found = []
  entries.forEach((entry, i) => {
    if (exists[i * 2] === true) found.push({ ...entry, kind: 'staking', address: entry.addresses.staking })
    if (exists[i * 2 + 1] === true) found.push({ ...entry, kind: 'buyback', address: entry.addresses.buyback })
  })
  if (!found.length) return []

  // Second pass: each vault's figures, and where its coin's creator fees go on this chain. Calls
  // vary per vault (a coin without a recorded position has no fee reads), so each keeps its slice.
  const plans = found.map(({ kind, address, launch, pair, positionTokenId }) => {
    const figures =
      kind === 'staking'
        ? [
            { address, abi: vaultArtifacts.stakingVaultAbi, functionName: 'totalStaked' },
            { address, abi: vaultArtifacts.stakingVaultAbi, functionName: 'reserved', args: [pair.address] },
            { address, abi: vaultArtifacts.stakingVaultAbi, functionName: 'reserved', args: [launch.token] },
          ]
        : [
            { address, abi: vaultArtifacts.buybackVaultAbi, functionName: 'burned' },
            { address, abi: vaultArtifacts.buybackVaultAbi, functionName: 'pending' },
          ]
    const locker = lockers[launch.factory]
    const fees =
      locker && positionTokenId != null
        ? [
            { address: locker, abi: artifacts.lockerAbi, functionName: 'lockedPositions', args: [BigInt(positionTokenId)] },
            { address: locker, abi: artifacts.lockerAbi, functionName: 'feeRecipientLocked', args: [BigInt(positionTokenId)] },
          ]
        : []
    return { figures, fees }
  })
  const results = await readAll(
    client,
    plans.flatMap(({ figures, fees }) => [...figures, ...fees])
  )

  const amount = (value) => (typeof value === 'bigint' ? String(value) : null)
  let at = 0
  return found.map(({ kind, address, launch, pair }, i) => {
    const { figures, fees } = plans[i]
    const values = results.slice(at, at + figures.length)
    const [position, locked] = fees.length ? results.slice(at + figures.length, at + figures.length + fees.length) : []
    at += figures.length + fees.length

    // lockedPositions: (creator, feeRecipient, quoteIsCurrency0, registered)
    const recipient = Array.isArray(position) && position[3] ? position[1] : null
    const receivesFees = Boolean(recipient) && isAddressEqual(recipient, address)
    const base = {
      token: launch.token,
      chainKey,
      kind,
      address,
      pair: pair.address,
      receivesFees,
      feesLocked: receivesFees && locked === true,
    }
    if (kind === 'staking') {
      const [total, pairRewards, coinRewards] = values
      return { ...base, totalStaked: amount(total), pairRewards: amount(pairRewards), coinRewards: amount(coinRewards) }
    }
    const [burned, pending] = values
    return {
      ...base,
      burned: amount(burned),
      toSpend: Array.isArray(pending) ? amount(pending[0]) : null,
      coinsToBurn: Array.isArray(pending) ? amount(pending[1]) : null,
    }
  })
}

async function build() {
  const launches = await listLaunches({ limit: MAX_LAUNCHES, sort: 'new' })
  const byChain = {}
  for (const launch of launches) {
    for (const chain of launch.chains) {
      if (chain.status !== 'launched' || !LAUNCH_CHAINS[chain.chainKey]) continue
      const pair = launchPair(launch, chain.chainKey)
      if (!pair) continue
      ;(byChain[chain.chainKey] ??= []).push({
        launch,
        pair,
        positionTokenId: chain.positionTokenId,
        addresses: coinVaults(chain.chainKey, launch.token, pair.address, launch.factory),
      })
    }
  }

  // A chain whose RPC fails drops out of this round rather than failing the directory
  const chains = await Promise.all(
    Object.entries(byChain).map(([chainKey, entries]) =>
      readChain(chainKey, entries).catch((error) => {
        console.error(`[vault-directory] ${chainKey}:`, error.shortMessage || error.message)
        return []
      })
    )
  )
  const vaults = chains.flat()
  const launchByToken = Object.fromEntries(launches.map((launch) => [launch.token, launch]))
  return { launchByToken, vaults, order: launches.map((launch) => launch.token) }
}

/**
 * The coins with a vault of `kind`, optionally only on one chain: each launch (as listLaunches gives
 * it) with its vaults of that kind. Coins whose creator locked fees to a vault come first, then
 * those whose fees go to one, then the newest.
 */
export async function listVaultCoins({ kind, chain } = {}) {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const pending = build()
    cache = { at: Date.now(), pending }
    // A failed build is not cached, so the next request tries again
    pending.catch(() => {
      if (cache?.pending === pending) cache = null
    })
  }
  const { launchByToken, vaults, order } = await cache.pending

  const grouped = new Map()
  for (const vault of vaults) {
    if (vault.kind !== kind || (chain && vault.chainKey !== chain)) continue
    if (!grouped.has(vault.token)) grouped.set(vault.token, [])
    grouped.get(vault.token).push(vault)
  }
  const rank = (list) => (list.some((vault) => vault.feesLocked) ? 2 : list.some((vault) => vault.receivesFees) ? 1 : 0)
  return order
    .filter((token) => grouped.has(token))
    .map((token) => ({ launch: launchByToken[token], vaults: grouped.get(token) }))
    .sort((a, b) => rank(b.vaults) - rank(a.vaults))
}
