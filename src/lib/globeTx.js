'use client'

/**
 * @file lib/globeTx.js
 * @description One write to HupGlobes or HupGlobeDecor from the connected wallet: switch to
 * LUKSO if needed, send, and wait for the receipt. Throws when the wallet refuses or the
 * transaction reverts, so callers only toast and refetch.
 */

import { formatUnits } from 'viem'
import { switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import { config } from '@/config/wagmi'
import { GLOBES_CHAIN_ID } from '@/config/globes'

const lyxNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })

/** "12.5 LYX" from wei. */
export const formatLyx = (wei) => `${lyxNumber.format(Number(formatUnits(wei ?? 0n, 18)))} LYX`

/**
 * @param {{ account: string, walletChainId?: number, address: string, abi: any[], functionName: string, args?: any[], value?: bigint }} request
 * @returns {Promise<string>} the transaction hash, once it is mined
 */
export async function sendGlobeTx({ account, walletChainId, address, abi, functionName, args = [], value }) {
  if (walletChainId !== GLOBES_CHAIN_ID) await switchChain(config, { chainId: GLOBES_CHAIN_ID })
  const hash = await writeContract(config, { account, address, abi, functionName, args, value, chainId: GLOBES_CHAIN_ID })
  const receipt = await waitForTransactionReceipt(config, { hash, chainId: GLOBES_CHAIN_ID, timeout: 120_000 })
  if (receipt.status !== 'success') throw new Error('The transaction was rejected onchain')
  return hash
}
