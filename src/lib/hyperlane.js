/**
 * @file lib/hyperlane.js
 * @description Moving LYX between LUKSO and Ethereum over Hyperlane's official route: what a move
 * costs, the transaction that makes it, and whether it has arrived. Hyperlane delivers by itself, so
 * nothing has to be claimed on the other side.
 *
 * Pure: it only describes calls, and callers make them.
 */

import { pad, parseAbi, parseEventLogs } from 'viem'
import { ETHEREUM_CHAIN_ID, HYPERLANE_MAILBOX, LUKSO_CHAIN_ID, LYX_ROUTE } from '@/config/swap'

export const lyxAbi = parseAbi([
  'function transferRemote(uint32 destination, bytes32 recipient, uint256 amount) payable returns (bytes32 messageId)',
  'function quoteGasPayment(uint32 destination) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])
const mailboxAbi = parseAbi(['function delivered(bytes32 messageId) view returns (bool)', 'event DispatchId(bytes32 indexed messageId)'])

const same = (left, right) => String(left ?? '').toLowerCase() === String(right ?? '').toLowerCase()

/** The network a move from this one goes to. */
export const otherChain = (chainId) => (chainId === LUKSO_CHAIN_ID ? ETHEREUM_CHAIN_ID : LUKSO_CHAIN_ID)

/** Reads what Hyperlane charges to deliver a move, in the coin of the network it leaves from. */
export const moveFeeCall = (fromChainId) => ({ address: LYX_ROUTE, abi: lyxAbi, functionName: 'quoteGasPayment', args: [otherChain(fromChainId)], chainId: fromChainId })

/**
 * The transaction that sends LYX to the other network.
 * @param {{fromChainId: number, recipient: string, amount: bigint, fee: bigint}} move `fee` from moveFeeCall.
 */
export const moveRequest = ({ fromChainId, recipient, amount, fee }) => ({
  address: LYX_ROUTE,
  abi: lyxAbi,
  functionName: 'transferRemote',
  args: [otherChain(fromChainId), pad(recipient), amount],
  // On LUKSO the LYX itself is the coin sent; on Ethereum it is a token the route burns
  value: fromChainId === LUKSO_CHAIN_ID ? amount + fee : fee,
  chainId: fromChainId,
})

/** The id a move can be followed by, from its receipt, or null. */
export const messageIdOf = (receipt, fromChainId) =>
  parseEventLogs({ abi: mailboxAbi, eventName: 'DispatchId', logs: receipt.logs }).find((log) => same(log.address, HYPERLANE_MAILBOX[fromChainId]))?.args.messageId ?? null

/** Reads whether a move has arrived. */
export const arrivedCall = (toChainId, messageId) => ({ address: HYPERLANE_MAILBOX[toChainId], abi: mailboxAbi, functionName: 'delivered', args: [messageId], chainId: toChainId })

/** How much LYX a transaction on Ethereum left an account with, beyond what it took. */
export const lyxReceived = (receipt, account) =>
  parseEventLogs({ abi: lyxAbi, eventName: 'Transfer', logs: receipt.logs })
    .filter((log) => same(log.address, LYX_ROUTE))
    .reduce((total, { args }) => total + (same(args.to, account) ? args.value : 0n) - (same(args.from, account) ? args.value : 0n), 0n)

/** Whether an address is run by a contract. A wallet with delegated code (EIP-7702) still has its own key. */
export const isContractCode = (code) => Boolean(code && code !== '0x' && !code.toLowerCase().startsWith('0xef0100'))

/**
 * Whether money may be sent to an address on a network. A Universal Profile or any other contract
 * account lives on the network it was made on; the same address elsewhere belongs to nobody, and
 * what is sent there is lost.
 * @param {Record<number, boolean>} contractOn Whether the address is a contract, by network.
 */
export const canReceiveOn = (contractOn, chainId) => contractOn[chainId] || !contractOn[otherChain(chainId)]

export const messageUrl = (messageId) => `https://explorer.hyperlane.xyz/message/${messageId}`
