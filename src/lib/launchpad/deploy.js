/**
 * @file lib/launchpad/deploy.js
 * @description Placing the launch stack on a chain, for /admin/launchpad. Everything lands at one
 * address on every chain:
 *   - the HupLaunchpadCcip library and the two code stores, holding Chainlink's published
 *     CrossChainToken and BurnMintTokenPool 2.0.0, go through the canonical CREATE2 deployer, so
 *     their addresses follow from their creation code alone;
 *   - the factory goes through CreateX's CREATE3 under the deployer's own salt, so its address
 *     follows from the deployer wallet alone, although its constructor takes each chain's own
 *     Uniswap and Chainlink addresses. Only the deployer wallet can place it.
 *   - the Hup staking and buyback vault factories (src/contracts/v2/Extensions), optional here, go
 *     through the canonical CREATE2 deployer with no constructor arguments: one address everywhere.
 * The factory creates its locker as its first CREATE. Nothing here sends a transaction: the page
 * journals and signs each request it builds.
 */

import { concat, encodeAbiParameters, getAddress, getContractAddress, keccak256, parseAbi, stringToHex, zeroHash } from 'viem'
import deployArtifacts from '@/abis/launchpad-deploy.json'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, LAUNCH_SETTINGS, SHARED } from '@/config/launchpadChains'
import { ccipRouterAbi } from '@/lib/launchpad/abis'
import { publicClient } from '@/lib/launchpad/market'
import { artifacts, factoryAddress, factorySalt } from '@/lib/launchpad/protocol'
import { buybackVaultFactoryAddress, stakingVaultFactoryAddress } from '@/lib/vaults'
import vaultArtifacts from '@/abis/hup-vaults.json'

const create2 = (bytecode) => getContractAddress({ opcode: 'CREATE2', from: SHARED.create2Deployer, salt: zeroHash, bytecode })

export const tokenCodeAddress = () => create2(deployArtifacts.tokenCode.bytecode)
export const poolCodeAddress = () => create2(deployArtifacts.poolCode.bytecode)
export const libraryAddress = () => getAddress(deployArtifacts.library.address)

export const lockerAddress = (factory) => getContractAddress({ opcode: 'CREATE', from: factory, nonce: 1n })

/** The canonical CREATE2 deployer takes salt ‖ creation code as calldata. */
export const create2Request = (initCode) => ({ to: SHARED.create2Deployer, data: concat([zeroHash, initCode]) })

/**
 * A chain's native coin as the factory records it: its symbol in bytes32 ("ETH", "BNB"). Chains
 * paired with the same native coin must open a coin at one value; different ones are not compared.
 */
export const nativeAssetOf = (key) => stringToHex(LAUNCH_CHAINS[key].chain.nativeCurrency.symbol, { size: 32 })

/**
 * The factory's constructor config on one chain. The protocol recipient claims the protocol's share
 * of every fee; only it can hand the claim on (HupLaunchpadLocker.transferProtocolRecipient, per
 * chain), so use a multisig on a mainnet. The admin may add chains for new coins and nothing else;
 * zero fixes the chain list for good.
 */
export function factoryConfig(key, protocolRecipient, admin) {
  const network = LAUNCH_CHAINS[key]
  const remotes = LAUNCH_CHAIN_KEYS.filter((other) => other !== key)
  return {
    protocolRecipient: getAddress(protocolRecipient),
    poolManager: network.poolManager,
    positionManager: network.positionManager,
    permit2: SHARED.permit2,
    ccipRouter: network.router,
    rmnProxy: network.rmn,
    tokenAdminRegistry: network.registry,
    registryModule: network.module,
    tokenCode: tokenCodeAddress(),
    poolCode: poolCodeAddress(),
    localSelector: network.selector,
    localNativeAsset: nativeAssetOf(key),
    remoteSelectors: remotes.map((other) => LAUNCH_CHAINS[other].selector),
    remoteNativeAssets: remotes.map(nativeAssetOf),
    admin: getAddress(admin),
    settings: LAUNCH_SETTINGS,
  }
}

const FACTORY_CONSTRUCTOR = artifacts.factoryAbi.find((item) => item.type === 'constructor').inputs
const createXAbi = parseAbi(['function deployCreate3(bytes32 salt, bytes initCode) payable returns (address newContract)'])

/** CreateX.deployCreate3(salt, creation code) for the connected deployer's factory on one chain. */
export function factoryRequest(key, deployer, protocolRecipient, admin) {
  const initCode = concat([deployArtifacts.factoryBytecode, encodeAbiParameters(FACTORY_CONSTRUCTOR, [factoryConfig(key, protocolRecipient, admin)])])
  return { address: SHARED.createX, abi: createXAbi, functionName: 'deployCreate3', args: [factorySalt(deployer), initCode] }
}

/**
 * Each step of the stack, in placement order, with its address for a deployer wallet. Without a
 * deployer the factory's and locker's addresses are unknown yet.
 */
export function stackPlan(deployer) {
  const factory = deployer ? factoryAddress(deployer) : null
  const locker = factory && lockerAddress(factory)
  return [
    { id: 'library', label: 'HupLaunchpadCcip library', address: libraryAddress(), initCode: deployArtifacts.library.bytecode },
    { id: 'tokenCode', label: 'Token code (Chainlink CrossChainToken 2.0.0)', address: tokenCodeAddress(), initCode: deployArtifacts.tokenCode.bytecode, codehash: deployArtifacts.tokenCode.codehash },
    { id: 'poolCode', label: 'Pool code (Chainlink BurnMintTokenPool 2.0.0)', address: poolCodeAddress(), initCode: deployArtifacts.poolCode.bytecode, codehash: deployArtifacts.poolCode.codehash },
    { id: 'factory', label: 'HupLaunchpad factory', address: factory, byDeployer: true },
    { id: 'locker', label: 'HupLaunchpadLocker', address: locker, byFactory: true },
    // Optional: the vaults a creator can point their fees at (Hup extensions, not the launchpad)
    { id: 'stakingVaultFactory', label: 'HupStakingVaultFactory (optional)', address: stakingVaultFactoryAddress(), initCode: vaultArtifacts.stakingVaultFactoryBytecode, optional: true },
    { id: 'buybackVaultFactory', label: 'HupBuybackVaultFactory (optional)', address: buybackVaultFactoryAddress(), initCode: vaultArtifacts.buybackVaultFactoryBytecode, optional: true },
  ]
}

/** Which steps exist on one chain. A code store with other code at its address is an error, never "placed". */
export async function readStackStatus(key, deployer) {
  const client = publicClient(key)
  const steps = stackPlan(deployer)
  const placed = await Promise.all(
    steps.map(async (step) => {
      if (!step.address) return [step.id, false]
      const code = await client.getCode({ address: step.address })
      const has = Boolean(code && code !== '0x')
      if (has && step.codehash && keccak256(code) !== step.codehash) throw new Error(`${LAUNCH_CHAINS[key].name}: unexpected code at the ${step.label} address`)
      return [step.id, has]
    }),
  )
  return Object.fromEntries(placed)
}

/**
 * A placed factory's admin and the chains new coins may list from it, with the launch chains it
 * does not list yet (a chain added to the app after this factory was placed).
 */
export async function readFactoryChains(key, factory) {
  const client = publicClient(key)
  const [admin, pendingAdmin, remotes] = await Promise.all(
    ['admin', 'pendingAdmin', 'remoteSelectors'].map((functionName) => client.readContract({ address: factory, abi: artifacts.factoryAbi, functionName })),
  )
  const listed = remotes.map((selector) => BigInt(selector))
  const missing = LAUNCH_CHAIN_KEYS.filter((other) => other !== key && !listed.includes(LAUNCH_CHAINS[other].selector))
  return { admin, pendingAdmin, missing }
}

/** The admin's HupLaunchpad.addChain for one launch chain, with its native coin. */
export const addChainRequest = (factory, key) => ({
  address: factory,
  abi: artifacts.factoryAbi,
  functionName: 'addChain',
  args: [LAUNCH_CHAINS[key].selector, nativeAssetOf(key)],
})

const v4BoundAbi = parseAbi(['function poolManager() view returns (address)'])

/**
 * The chain's config checked onchain before anything is placed: code at every address the factory
 * takes, the v4 periphery bound to its PoolManager, and a CCIP lane to every other launch chain.
 */
export async function verifyChain(key) {
  const network = LAUNCH_CHAINS[key]
  const client = publicClient(key)
  const chainId = await client.getChainId()
  if (chainId !== network.chain.id) throw new Error(`${network.name}: the RPC answers for chain ${chainId}`)

  const fields = {
    router: network.router,
    registry: network.registry,
    module: network.module,
    rmn: network.rmn,
    poolManager: network.poolManager,
    positionManager: network.positionManager,
    stateView: network.stateView,
    quoter: network.quoter,
    universalRouter: network.universalRouter,
    permit2: SHARED.permit2,
    create2Deployer: SHARED.create2Deployer,
    createX: SHARED.createX,
  }
  await Promise.all(
    Object.entries(fields).map(async ([field, address]) => {
      const code = await client.getCode({ address })
      if (!code || code === '0x') throw new Error(`${network.name}: no contract at ${field} (${address})`)
    }),
  )
  await Promise.all(
    ['positionManager', 'stateView', 'quoter', 'universalRouter'].map(async (field) => {
      const bound = await client.readContract({ address: network[field], abi: v4BoundAbi, functionName: 'poolManager' })
      if (getAddress(bound) !== getAddress(network.poolManager)) throw new Error(`${network.name}: ${field} is bound to another PoolManager`)
    }),
  )
  for (const other of LAUNCH_CHAIN_KEYS.filter((item) => item !== key)) {
    const open = await client.readContract({ address: network.router, abi: ccipRouterAbi, functionName: 'isChainSupported', args: [LAUNCH_CHAINS[other].selector] })
    if (!open) throw new Error(`${network.name}: no CCIP lane to ${LAUNCH_CHAINS[other].name}`)
  }
}
