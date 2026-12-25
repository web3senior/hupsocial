/**
 * @file config/swap.js
 * @description Swaps between ETH on Ethereum and LYX on LUKSO: the two coins, the contracts they go
 * through, Hup's fee and the safety limits. Server-safe, so the browser and Hupi read one file.
 *
 * LUKSO has no exchange Hup uses, so every swap has two parts: KyberSwap trades ETH and LYX on
 * Ethereum (lib/ethereumExchange.js), and Hyperlane moves LYX between the two networks
 * (lib/hyperlane.js).
 */

export const ETHEREUM_CHAIN_ID = 1
export const LUKSO_CHAIN_ID = 42

export const SWAP_COINS = Object.freeze([
  { symbol: 'ETH', chainId: ETHEREUM_CHAIN_ID, network: 'Ethereum' },
  { symbol: 'LYX', chainId: LUKSO_CHAIN_ID, network: 'LUKSO' },
])

/** The coin with this symbol ("eth", "$LYX"), or null. */
export const swapCoin = (symbol) => SWAP_COINS.find((coin) => coin.symbol === String(symbol ?? '').trim().replace(/^\$/, '').toUpperCase()) ?? null

/** The coin a swap from this one ends in. */
export const otherCoin = (coin) => SWAP_COINS.find((other) => other.symbol !== coin.symbol)

// Hyperlane's official LYX route, from its public registry (deployments/warp_routes/LYX). The same
// address on both networks: on LUKSO it holds the LYX that left, on Ethereum it is the LYX token.
// Read onchain 2026-12-25: each side names the other as its only counterpart
export const LYX_ROUTE = '0xC210B2cB65ed3484892167F5e05F7ab496Ab0598'
export const HYPERLANE_MAILBOX = Object.freeze({
  [ETHEREUM_CHAIN_ID]: '0xc005dc82818d67AF737725bD4bf75435d065D239',
  [LUKSO_CHAIN_ID]: '0x2f2aFaE1139Ce54feFC03593FeE8AB2aDF4a85A7',
})

// The only contract a KyberSwap trade may be sent to, whatever its API answers
export const KYBER_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'

/**
 * Hup's fee on swaps, on /swap and in Hupi, in hundredths of a percent. Always taken in ETH, inside
 * the exchange itself (KyberSwap's integrator fee). The admin sets the rate on the admin page (0 turns it off) and lib/swapFeeServer.js reads it; this one applies until then.
 */
export const DEFAULT_SWAP_FEE_BPS = 25
export const MAX_SWAP_FEE_BPS = 100

/** The rate in basis points when it is one Hup may charge, or null. */
export const validSwapFeeBps = (value) => (Number.isInteger(value) && value >= 0 && value <= MAX_SWAP_FEE_BPS ? value : null)

/** What the admin typed as a percentage ("0.25"), in basis points, or null when it is not a rate Hup may charge. */
export const swapFeeBpsFromPercent = (text) => {
  const percent = String(text ?? '').trim().replace(',', '.')
  return /^\d+(\.\d{0,2})?$/.test(percent) ? validSwapFeeBps(Math.round(Number(percent) * 100)) : null
}

// How far the price may move between the quote and the block
export const SWAP_SLIPPAGE_BPS = 100

// What a trade loses to its own size. LYX has little liquidity on Ethereum, so past the first limit
// the member is warned, and past the second the swap is refused
export const LOSS_WARN_BPS = 300
export const LOSS_BLOCK_BPS = 1500
