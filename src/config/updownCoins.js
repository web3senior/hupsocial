/**
 * @file config/updownCoins.js
 * @description Display data for Up or Down coins (/predict/updown): full name, logo and brand
 * colour. Markets themselves live onchain in HupUpDown; this only dresses them. A coin with no
 * logo here (or not listed at all) shows a monogram in its colour, so a market the admin adds for
 * a new ticker still renders. Drop an SVG in /public and set `logo` to give it a real mark; add
 * `tile: true` when the SVG paints its own full background (a square or circle), so it fills the
 * frame instead of sitting padded on a quiet tile like a bare mark.
 */

export const UPDOWN_COINS = {
  BTC: { name: 'Bitcoin', logo: '/networks/bitcoin.svg', color: '#F7931A', tile: true },
  ETH: { name: 'Ethereum', logo: '/networks/ethereum.svg', color: '#627EEA', tile: true },
  LYX: { name: 'LUKSO', logo: '/networks/lukso.svg', color: '#FE005B' },
  BNB: { name: 'BNB', logo: '/networks/bsc.svg', color: '#F0B90B', tile: true },
  XRP: { name: 'XRP', logo: null, color: '#23292F' },
  SOL: { name: 'Solana', logo: '/launchpad/solana.svg', color: '#9945FF', tile: true },
  TRX: { name: 'TRON', logo: null, color: '#EB0029' },
  HYPE: { name: 'Hyperliquid', logo: '/networks/hyperevm.svg', color: '#0F3933' },
  ZEC: { name: 'Zcash', logo: null, color: '#F4B728' },
  DOGE: { name: 'Dogecoin', logo: null, color: '#C2A633' },
  LINK: { name: 'Chainlink', logo: '/launchpad/chainlink.svg', color: '#2A5ADA' },
}

/** Display data for a ticker, with a neutral fallback for one this file doesn't know. */
export const coinInfo = (symbol) => UPDOWN_COINS[symbol] || { name: symbol, logo: null, color: '#64748B' }
