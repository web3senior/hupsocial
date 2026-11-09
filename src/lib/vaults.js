/**
 * @file lib/vaults.js
 * @description Where Hup staking and buyback vaults live (src/contracts/v2/Extensions). Both
 * factories are placed through the canonical CREATE2 deployer with no constructor arguments, so each
 * has one address on every chain, and every vault is CREATE2'd from its settings, so its address is
 * known before it exists: a launchpad creator can point their fees at a coin's vault before
 * launching, and whatever arrives there waits for the vault. Pure, so pages and tests agree.
 */

import { concat, encodeAbiParameters, getAddress, getContractAddress, keccak256, parseAbiParameters, zeroAddress, zeroHash } from 'viem'
import vaults from '@/abis/hup-vaults.json'
import { SHARED } from '@/config/launchpadChains'
import { VAULT_DEFAULTS } from '@/config/vaults'

export { vaults as vaultArtifacts }

const create2 = (from, salt, bytecode) => getContractAddress({ opcode: 'CREATE2', from, salt, bytecode })

export const stakingVaultFactoryAddress = () => create2(SHARED.create2Deployer, zeroHash, vaults.stakingVaultFactoryBytecode)
export const buybackVaultFactoryAddress = () => create2(SHARED.create2Deployer, zeroHash, vaults.buybackVaultFactoryBytecode)

const STAKING_ARGS = parseAbiParameters('address, uint32, address[]')
const POOL_KEY = '(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)'
const BUYBACK_ARGS = parseAbiParameters(`address, ${POOL_KEY}, address, uint16`)

/**
 * The staking vault for a token: by default it pays in the native coin and the token itself, which
 * is what a launchpad coin's fees arrive in on an ETH-paired chain. Pass `currencies` for others.
 */
export function stakingVaultAddress(token, { rewardPeriod = VAULT_DEFAULTS.rewardPeriodSeconds, currencies } = {}) {
  const list = (currencies ?? [zeroAddress, token]).map((currency) => getAddress(currency))
  const args = encodeAbiParameters(STAKING_ARGS, [getAddress(token), rewardPeriod, list])
  return create2(stakingVaultFactoryAddress(), keccak256(args), concat([vaults.stakingVaultBytecode, args]))
}

/** The buyback vault for a coin on one Uniswap v4 pool. */
export function buybackVaultAddress(poolManager, key, coin, { maxImpactBps = VAULT_DEFAULTS.buybackImpactBps } = {}) {
  const args = encodeAbiParameters(BUYBACK_ARGS, [getAddress(poolManager), key, getAddress(coin), maxImpactBps])
  return create2(buybackVaultFactoryAddress(), keccak256(args), concat([vaults.buybackVaultBytecode, args]))
}
