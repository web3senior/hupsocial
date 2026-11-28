/**
 * @file lib/skills/tokens.js
 * @description How the skills carry tokens, wallets and amounts. Pure — no framework imports, so
 * the skill logic stays testable under plain Node.
 */

import { getAddress, isAddress } from 'viem'
import { SOLANA_MAINNET_ID } from '@/config/solana'

/** The aggregators' placeholder for a chain's gas token. */
export const NATIVE_EVM = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
/** Wrapped SOL, which stands for SOL on Solana routes. */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'
const ZERO = '0x0000000000000000000000000000000000000000'

const isMint = (value) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(value ?? ''))

export const isSolana = (chainId) => Number(chainId) === SOLANA_MAINNET_ID

/**
 * A token as the skills carry it: checksummed EVM address, Solana mint, or the chain's gas token
 * (NATIVE_EVM on EVM chains, the wSOL mint on Solana). "native", the zero address and 0xEeee… all
 * mean the gas token. Returns null when the value is not a token on that chain.
 */
export const parseToken = (chainId, raw) => {
  const value = String(raw ?? '').trim()
  if (!value) return null
  const lower = value.toLowerCase()
  const native = lower === 'native' || lower === ZERO || lower === NATIVE_EVM.toLowerCase()
  if (isSolana(chainId)) return native ? WSOL_MINT : isMint(value) ? value : null
  if (native) return NATIVE_EVM
  return isAddress(value) ? getAddress(value) : null
}

/** A wallet on that chain: checksummed EVM address or a Solana public key, else null. */
export const parseWallet = (chainId, raw) => {
  const value = String(raw ?? '').trim()
  if (isSolana(chainId)) return isMint(value) ? value : null
  return isAddress(value) ? getAddress(value) : null
}

/** A positive integer amount in smallest units, as a string, else null. */
export const parseAmount = (raw) => (/^[1-9][0-9]{0,40}$/.test(String(raw ?? '')) ? String(raw) : null)
