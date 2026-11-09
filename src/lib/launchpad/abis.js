/**
 * @file lib/launchpad/abis.js
 * @description The third-party calls coins make: Chainlink CCIP's router and registry, Uniswap
 * v4's StateView, V4Quoter and UniversalRouter, and Permit2. The launchpad contracts themselves come from the
 * build of src/contracts/launchpad in abis/launchpad.json (scripts/launchpad-contracts.mjs).
 */

import { parseAbi } from 'viem'

const MESSAGE = '(bytes receiver, bytes data, (address token, uint256 amount)[] tokenAmounts, address feeToken, bytes extraArgs)'
const POOL_KEY = '(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)'

export const ccipRouterAbi = parseAbi([
  'function isChainSupported(uint64 chainSelector) view returns (bool)',
  `function getFee(uint64 destinationChainSelector, ${MESSAGE} message) view returns (uint256)`,
  `function ccipSend(uint64 destinationChainSelector, ${MESSAGE} message) payable returns (bytes32)`,
])

export const tokenAdminRegistryAbi = parseAbi(['function getPool(address token) view returns (address)'])

export const stateViewAbi = parseAbi([
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getLiquidity(bytes32 poolId) view returns (uint128)',
  'function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)',
  'function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
])

export const positionManagerAbi = parseAbi([
  `function getPoolAndPositionInfo(uint256 tokenId) view returns (${POOL_KEY} poolKey, uint256 info)`,
])

export const quoterAbi = parseAbi([
  `function quoteExactInputSingle((${POOL_KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
])

export const universalRouterAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable'])

export const permit2Abi = parseAbi([
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
])
