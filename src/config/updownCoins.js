/**
 * @file config/updownCoins.js
 * @description Display data for Up or Down coins: full name and brand colour. Markets themselves
 * live onchain in HupUpDown; this only dresses them. Logos are files, not config: drop
 * /public/coins/<ticker>.svg (lowercase, e.g. zec.svg) and CoinLogo picks it up; a coin without
 * one shows a monogram in its colour. Add `tile: true` when the SVG paints its own full background
 * (a square or circle), so it fills the frame instead of sitting padded on a quiet tile like a bare
 * mark. A ticker not listed here still renders, with its symbol as the name.
 */

export const UPDOWN_COINS = {
  BTC: { name: 'Bitcoin', color: '#F7931A', tile: true },
  ETH: { name: 'Ethereum', color: '#627EEA', tile: true },
  LYX: { name: 'LUKSO', color: '#FE005B' },
  BNB: { name: 'BNB', color: '#F0B90B', tile: true },
  XRP: { name: 'XRP', color: '#23292F' },
  SOL: { name: 'Solana', color: '#9945FF' },
  TRX: { name: 'TRON', color: '#EB0029', tile: true },
  HYPE: { name: 'Hyperliquid', color: '#0F3933' },
  ZEC: { name: 'Zcash', color: '#F4B728', tile: true },
  DOGE: { name: 'Dogecoin', color: '#C2A633', tile: true },
  LINK: { name: 'Chainlink', color: '#2A5ADA' },
}

/** Display data for a ticker, with a neutral fallback for one this file doesn't know. */
export const coinInfo = (symbol) => UPDOWN_COINS[symbol] || { name: symbol, color: '#64748B' }

/** Where a ticker's logo lives: /public/coins/<ticker>.svg. */
export const coinLogoUrl = (symbol) => `/coins/${String(symbol).toLowerCase()}.svg`
