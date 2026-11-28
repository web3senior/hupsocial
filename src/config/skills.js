/**
 * @file config/skills.js
 * @description The Hup Skills catalog: the APIs agents call on Hup, what each costs, and which
 * chains it answers for. Isomorphic — the /agents/skills page renders it and the API serves it, so
 * a price or chain changed here changes both.
 *
 * Paid endpoints settle over x402 (USDC on Base) only after the call succeeds; a free endpoint
 * earns from the trade fee carried in the transaction it builds instead.
 */

import { SOLANA_MAINNET_ID } from '@/config/solana'

// --- Chains ---

/** Hup's mainnets, by the ids the rest of the app uses (Solana is 501). Testnets never appear. */
export const SKILL_CHAINS = Object.freeze({
  1: 'Ethereum',
  42: 'LUKSO',
  56: 'BNB Chain',
  137: 'Polygon',
  143: 'Monad',
  1868: 'Soneium',
  4663: 'Robinhood',
  8453: 'Base',
  42161: 'Arbitrum',
  42220: 'Celo',
  43114: 'Avalanche',
  [SOLANA_MAINNET_ID]: 'Solana',
})

const ALL_CHAINS = Object.keys(SKILL_CHAINS).map(Number)

/* Coverage checked against each provider's live API on 2026-11-17:
   - GoPlus token security: every Hup mainnet but LUKSO and Celo
   - KyberSwap: 1, 56, 137, 143, 4663, 8453, 42161, 43114; Velora: 1, 56, 137, 8453, 42161, 43114
   - Jupiter for Solana. Nothing routes LUKSO, Soneium or Celo for us yet. */
const SECURITY_FULL = [1, 56, 137, 143, 1868, 4663, 8453, 42161, 43114, SOLANA_MAINNET_ID]
const SECURITY_BASIC = [42, 42220]
const SWAP_CHAINS = [1, 56, 137, 143, 4663, 8453, 42161, 43114, SOLANA_MAINNET_ID]

// --- Catalog ---

/** Categories set each skill bot's glow, so a kind of skill reads the same everywhere. */
export const SKILL_CATEGORIES = Object.freeze({
  data: { label: 'Data', hue: 205 },
  security: { label: 'Security', hue: 152 },
  trading: { label: 'Trading', hue: 186 },
  verdict: { label: 'Verdict', hue: 286 },
})

/**
 * @typedef {object} SkillEndpoint
 * @property {string} id Stable id, used in the call log.
 * @property {'GET'|'POST'} method
 * @property {string} path Under the site origin.
 * @property {number} priceUsd 0 for free.
 * @property {string} summary
 * @property {{name: string, required: boolean, description: string}[]} params
 * @property {object} example A response shaped like the real one.
 */

export const SKILLS = Object.freeze([
  {
    slug: 'token-price',
    name: 'Token Price',
    category: 'data',
    tagline: 'Live price, 24h move, liquidity and FDV for any token',
    description:
      'One call returns a token’s USD price with its 24h change, liquidity, volume, FDV and market cap, read from GeckoTerminal and DefiLlama. Built for agents that check a price many times a minute, so it costs a tenth of a cent.',
    chains: ALL_CHAINS.map((id) => ({ id, coverage: 'full' })),
    endpoints: [
      {
        id: 'price',
        method: 'GET',
        path: '/api/v1/skills/price',
        priceUsd: 0.001,
        summary: 'Price and market numbers for one token',
        params: [
          { name: 'chainId', required: true, description: 'Chain id (Solana is 501)' },
          { name: 'token', required: true, description: 'Token address or Solana mint; "native" for the gas token' },
        ],
        example: {
          chainId: 8453,
          token: '0x4200000000000000000000000000000000000006',
          symbol: 'WETH',
          priceUsd: 3180.42,
          change24h: -1.37,
          liquidityUsd: 48210000,
          volume24hUsd: 120400000,
          fdvUsd: null,
          marketCapUsd: null,
        },
      },
    ],
  },
  {
    slug: 'token-security',
    name: 'Token Security',
    category: 'security',
    tagline: 'Honeypot, tax, owner and mint checks before a trade',
    description:
      'Screens a token for the traps that cost traders money: honeypots, buy and sell tax, hidden or reclaimable ownership, unlimited minting, blacklists, paused transfers and upgradeable code. GoPlus data plus Hup’s own onchain reads, scored 0 to 100. Where GoPlus does not reach, the onchain checks still run and the answer says its coverage is basic.',
    chains: [...SECURITY_FULL.map((id) => ({ id, coverage: 'full' })), ...SECURITY_BASIC.map((id) => ({ id, coverage: 'basic' }))],
    endpoints: [
      {
        id: 'security',
        method: 'GET',
        path: '/api/v1/skills/security',
        priceUsd: 0.005,
        summary: 'Risk score and flags for one token',
        params: [
          { name: 'chainId', required: true, description: 'Chain id (Solana is 501)' },
          { name: 'token', required: true, description: 'Token address or Solana mint' },
        ],
        example: {
          chainId: 8453,
          token: '0x…',
          coverage: 'full',
          risk: 'high',
          score: 20,
          flags: [
            { id: 'honeypot', severity: 'high', label: 'Cannot be sold (honeypot)' },
            { id: 'sell_tax', severity: 'high', label: 'Sell tax 35%' },
          ],
          tax: { buy: 0, sell: 0.35 },
        },
      },
    ],
  },
  {
    slug: 'smart-swap',
    name: 'Smart Swap',
    category: 'trading',
    tagline: 'The best of several aggregators, after gas, as a transaction to sign',
    description:
      'Asks KyberSwap and Velora (Jupiter on Solana) at once, ranks every route by what actually reaches the wallet after gas, simulates the winner when it can, and returns it as an unsigned transaction. Free to call: Hup earns a small fee inside the swap itself, applied the same way on every route so the ranking stays fair.',
    chains: SWAP_CHAINS.map((id) => ({ id, coverage: 'full' })),
    endpoints: [
      {
        id: 'swap-quote',
        method: 'GET',
        path: '/api/v1/skills/swap/quote',
        priceUsd: 0,
        summary: 'Best route plus alternatives, built for one wallet',
        params: [
          { name: 'chainId', required: true, description: 'Chain id (Solana is 501)' },
          { name: 'fromToken', required: true, description: 'Token to sell; "native" for the gas token' },
          { name: 'toToken', required: true, description: 'Token to buy; "native" for the gas token' },
          { name: 'amount', required: true, description: 'Amount to sell, in the token’s smallest unit' },
          { name: 'fromAddress', required: true, description: 'The wallet that will sign' },
          { name: 'slippage', required: false, description: 'Fraction, 0.001 to 0.05 (default 0.01)' },
        ],
        example: {
          best: {
            source: 'kyber',
            toAmount: '31420000000000000',
            toAmountMin: '31105800000000000',
            gasUsd: 0.01,
            netUsd: 99.71,
            simulated: true,
            approvalAddress: '0x…',
            transaction: { to: '0x…', data: '0x…', value: '0', chainId: 8453 },
          },
          alternatives: [{ source: 'velora', netUsd: 99.52, diffUsd: -0.19 }],
          savedUsd: 0.19,
        },
      },
    ],
  },
  {
    slug: 'trade-verdict',
    name: 'Trade Verdict',
    category: 'verdict',
    tagline: 'Should I buy this? One answer from security, liquidity and the best route',
    description:
      'Runs Token Security, Token Price and Smart Swap together and answers go, caution or avoid with the reasons: honeypots and taxes, thin liquidity, price impact, and whether a route even exists. Pass a wallet and the verdict carries the transaction to sign.',
    chains: SWAP_CHAINS.map((id) => ({ id, coverage: 'full' })),
    endpoints: [
      {
        id: 'verdict',
        method: 'GET',
        path: '/api/v1/skills/verdict',
        priceUsd: 0.03,
        summary: 'Go, caution or avoid for buying one token',
        params: [
          { name: 'chainId', required: true, description: 'Chain id (Solana is 501)' },
          { name: 'token', required: true, description: 'Token to buy' },
          { name: 'amount', required: true, description: 'Amount of payWith to spend, smallest unit' },
          { name: 'payWith', required: false, description: 'Token to pay with (default "native")' },
          { name: 'fromAddress', required: false, description: 'Wallet; when given, the verdict includes the swap transaction' },
        ],
        example: {
          verdict: 'caution',
          score: 58,
          reasons: ['Liquidity is thin: $18.2K', 'Price impact 3.4%'],
          security: { risk: 'low', score: 90, coverage: 'full' },
          price: { priceUsd: 0.0182, liquidityUsd: 18200 },
          quote: { source: 'kyber', priceImpact: 0.034, netUsd: 96.6 },
        },
      },
    ],
  },
])

// --- Lookups ---

/** The skill with this slug, or null. */
export const skillBySlug = (slug) => SKILLS.find((skill) => skill.slug === slug) ?? null

/** An endpoint with its skill, by endpoint id, or null. */
export const skillEndpoint = (id) => {
  for (const skill of SKILLS) {
    const endpoint = skill.endpoints.find((entry) => entry.id === id)
    if (endpoint) return { skill, endpoint }
  }
  return null
}

/** The coverage a skill has on a chain: 'full', 'basic', or null when it does not answer there. */
export const skillCoverage = (skill, chainId) => skill.chains.find((chain) => chain.id === Number(chainId))?.coverage ?? null

/** Display price: "Free", or "$0.005" with as many decimals as the price needs. */
export const formatSkillPrice = (priceUsd) =>
  priceUsd > 0
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(priceUsd)
    : 'Free'
