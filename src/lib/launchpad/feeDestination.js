/**
 * @file lib/launchpad/feeDestination.js
 * @description Where a launchpad coin's creator fee share goes on one chain, and the Hup vaults it
 * can go to. A coin's staking vault pays in that chain's pair and the coin itself, the two currencies
 * its fees arrive in; its buyback vault buys on that chain's pool. Both are CREATE2'd from those
 * settings, so their addresses are known before they exist.
 */

import { getAddress, isAddressEqual, parseAbi, zeroAddress } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { publicClient } from '@/lib/launchpad/market'
import { artifacts, poolKey } from '@/lib/launchpad/protocol'
import { buybackVaultAddress, buybackVaultFactoryAddress, stakingVaultAddress, stakingVaultFactoryAddress, vaultArtifacts } from '@/lib/vaults'

/**
 * The coin's staking and buyback vaults on one chain, made or not. `quote` is that chain's pair
 * (zeroAddress for ETH); `factory` launched the coin, and its pool names it as the hook.
 */
export function coinVaults(chainKey, token, quote = zeroAddress, factory = undefined) {
  return {
    staking: stakingVaultAddress(token, { currencies: [quote, token] }),
    buyback: buybackVaultAddress(LAUNCH_CHAINS[chainKey].poolManager, poolKey(token, quote, factory), token),
  }
}

const splitsAbi = parseAbi(['function isSplit(address) view returns (bool)'])
// HupSplits shares one address on every chain it is placed on (config/contracts.js `splits`)
const HUP_SPLITS = '0x0e12F47E8EE3488343A68bb792C89c934c428349'

/**
 * The creator's fee recipient on one chain, what it is, and whether it is locked. `kind` is
 * 'creator', 'staking', 'buyback', 'split', 'contract' or 'wallet'.
 */
export async function readFeeDestination(chainKey, launch, positionTokenId, quote) {
  const client = publicClient(chainKey)
  const blockNumber = await client.getBlockNumber()
  const locker = await client.readContract({ address: launch.factory, abi: artifacts.factoryAbi, functionName: 'locker', blockNumber })
  const [position, locked] = await Promise.all([
    client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'lockedPositions', args: [BigInt(positionTokenId)], blockNumber }),
    client.readContract({ address: locker, abi: artifacts.lockerAbi, functionName: 'feeRecipientLocked', args: [BigInt(positionTokenId)], blockNumber }),
  ])
  if (!position[3] || !isAddressEqual(position[0], launch.creator)) throw new Error('The fee position is not registered to this launch creator.')
  const recipient = getAddress(position[1])
  const vaults = coinVaults(chainKey, launch.token, quote, launch.factory)

  let kind = 'wallet'
  if (isAddressEqual(recipient, launch.creator)) kind = 'creator'
  else if (isAddressEqual(recipient, vaults.staking)) kind = 'staking'
  else if (isAddressEqual(recipient, vaults.buyback)) kind = 'buyback'
  else {
    const [code, isSplit] = await Promise.all([
      client.getCode({ address: recipient }).catch(() => undefined),
      client.readContract({ address: HUP_SPLITS, abi: splitsAbi, functionName: 'isSplit', args: [recipient] }).catch(() => false),
    ])
    kind = isSplit ? 'split' : code && code !== '0x' ? 'contract' : 'wallet'
  }
  return { locker, recipient, locked, kind, vaults, blockNumber }
}

/** Whether the vault factories are placed on a chain: the pages offer to create vaults only then. */
export async function vaultFactoriesPlaced(chainKey) {
  const client = publicClient(chainKey)
  const codes = await Promise.all([stakingVaultFactoryAddress(), buybackVaultFactoryAddress()].map((address) => client.getCode({ address }).catch(() => undefined)))
  return { staking: Boolean(codes[0] && codes[0] !== '0x'), buyback: Boolean(codes[1] && codes[1] !== '0x') }
}

export { vaultArtifacts, stakingVaultFactoryAddress, buybackVaultFactoryAddress }
