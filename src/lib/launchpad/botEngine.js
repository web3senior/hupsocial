'use client'

/**
 * @file lib/launchpad/botEngine.js
 * @description The browser arbitrage bot's brain and hands, after CCT's bot (lib/market.js
 * `directions`, lib/math.js `assess`) and the Pangea bot. A coin trades in its own Uniswap v4
 * market on each chain, so its prices drift apart. This file holds what both strategies share, and
 * the 'stock' strategy: the bot buys with ETH where the coin is cheap and, in the same round, sells
 * coins it already holds where it is dear. The default 'bridge' strategy (lib/launchpad/botBridge.js)
 * buys, carries the coins over Chainlink CCIP to its own address and sells on arrival, so it holds
 * nothing between trades.
 *
 * What it trades is a target: a token the user added by its contract address, with, per chain, the
 * address and the v4 pool it trades in against native ETH. A Hup coin is recognised and takes its
 * launch pool; any other token can sit at another address on each chain, in a pool with its own
 * fee, tick spacing and hook. validateToken checks every one onchain before it is saved.
 *
 * It signs with the key the vault unlocked, and only ever calls the UniversalRouter, Permit2 and
 * the target's own token on the launch chains. Every send is journalled first (lib/launchpad/txJournal.js);
 * a send whose outcome is unknown halts the bot and is never retried. Trades of Hup coins are
 * posted to api/v1/launchpad/trades, which checks them onchain before recording them.
 */

import { createWalletClient, erc20Abi, fallback, formatEther, getAddress, http, isAddress, maxUint48, parseEther, zeroAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, SHARED } from '@/config/launchpadChains'
import { nativePair } from '@/config/launchpadStocks'
import { permit2Abi, stateViewAbi, universalRouterAbi } from '@/lib/launchpad/abis'
import { publicClient, quoteSwap } from '@/lib/launchpad/market'
import { encodeSwap, ethPoolKey, minimumOut, poolIdOfKey, poolKey, priceFromSqrt, spreadBps } from '@/lib/launchpad/protocol'
import { journal, updateJournal } from '@/lib/launchpad/txJournal'

// Gas a swap's quote leaves out (approvals, the router's own work), as CCT's bot adds
export const GAS_OVERHEAD = 150_000n
const SWAP_DEADLINE_S = 300
// Permit2 lets the router pull a coin for thirty days, capped at a few times the trade
const PERMIT_DAYS = 30

export const DEFAULT_SETTINGS = {
  maxTradeEth: '0.002',
  minProfitEth: '0.00001',
  slippagePercent: 1,
  steps: 5,
  minGapBps: 220,
  reserveEth: '0.002',
  dailyEth: '0.05',
  maxLossEth: '0.01',
  intervalS: 30,
  paper: true,
  // 'bridge': buy, move the coins over CCIP, sell on arrival, holding nothing between trades.
  // 'stock': keep a stock on every chain and trade both legs at once (any token, not just Hup coins)
  strategy: 'bridge',
  // 'fast' takes only CCIP fast moves (minutes); 'any' falls back to finality (up to ~25 min)
  bridgeSpeed: 'fast',
  // After the coins land: wait up to this long for the sale to clear the minimum profit, then sell anyway
  holdMinutes: '5',
  // The most a CCIP fee may cost before a trade is refused
  maxCcipFeeEth: '0.01',
  // Which launch chains the bot trades between (two at least), and the tokens the user added
  chains: LAUNCH_CHAIN_KEYS,
  tokens: [],
}

/** Uniswap v4's standard fee tiers and their usual tick spacing, for the custom token form. */
export const POOL_PRESETS = [
  { label: '1% · 200', fee: 10_000, tickSpacing: 200 },
  { label: '0.3% · 60', fee: 3_000, tickSpacing: 60 },
  { label: '0.05% · 10', fee: 500, tickSpacing: 10 },
  { label: '0.01% · 1', fee: 100, tickSpacing: 1 },
]

/** The chosen chains that are still launch chains, in the app's order. */
export const selectedChains = (settings) => LAUNCH_CHAIN_KEYS.filter((key) => (settings?.chains ?? LAUNCH_CHAIN_KEYS).includes(key))

// A Hup coin's own pool: native ETH at the factory's fee tier and spacing, with the factory as its
// hook, which only gates who opens the pool (HupLaunchpad._poolKeyFor)
export const COIN_POOL = { fee: poolKey(zeroAddress).fee, tickSpacing: poolKey(zeroAddress).tickSpacing, hooks: poolKey(zeroAddress).hooks }

/** A saved token as a target: its address and pool on each chain. */
export const toTarget = (entry) => ({
  id: entry.id,
  symbol: entry.symbol,
  name: entry.name,
  source: entry.source ?? 'custom',
  decimals: entry.decimals ?? 18,
  ccipPool: entry.ccipPool ?? null,
  chains: Object.fromEntries(Object.entries(entry.chains).map(([key, chain]) => [key, { token: getAddress(chain.token), pool: ethPoolKey(chain) }])),
})

/** The user's tokens that trade on two chosen chains or more; each scan works the chosen chains it is on. */
export const tradableTargets = (tokens = [], chains = LAUNCH_CHAIN_KEYS) =>
  chains.length < 2 ? [] : tokens.map(toTarget).filter((target) => chains.filter((key) => target.chains[key]).length >= 2)

const walletClients = new Map()
function walletClient(privateKey, key) {
  const account = privateKeyToAccount(privateKey)
  const id = `${account.address}:${key}`
  if (!walletClients.has(id)) {
    const network = LAUNCH_CHAINS[key]
    walletClients.set(id, createWalletClient({ account, chain: network.chain, transport: fallback(network.rpc.map((url) => http(url))) }))
  }
  return walletClients.get(id)
}

/** ETH on every launch chain, and the target's token where it has one. */
export async function readBotBalances(address, target = null) {
  const entries = await Promise.all(
    LAUNCH_CHAIN_KEYS.map(async (key) => {
      const client = publicClient(key)
      const token = target?.chains[key]?.token
      const [eth, balance] = await Promise.all([
        client.getBalance({ address }),
        token ? client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n) : 0n,
      ])
      return [key, { eth, balance }]
    }),
  )
  return Object.fromEntries(entries)
}

/** A pool's price, in ETH per token at 1e18 for an 18-decimal token; 0 when it is not initialized. */
export async function readPoolPrice(key, pool) {
  const [sqrtPriceX96] = await publicClient(key).readContract({ address: LAUNCH_CHAINS[key].stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [poolIdOfKey(pool)] })
  return priceFromSqrt(sqrtPriceX96)
}

/** ETH sizes to try, halving down from the maximum, as CCT's ladder does. */
export function ladder(max, steps) {
  const sizes = []
  for (let i = steps - 1; i >= 0; i--) sizes.push(max >> BigInt(i))
  return sizes.filter((size) => size > 0n)
}

/**
 * A target's price on every chosen chain and the widest gap among them: the cheapest chain to buy
 * on, the dearest to sell on. Carries `skip` when there is no gap worth a look.
 */
export async function priceGap(target, settings) {
  const listed = selectedChains(settings).filter((key) => target.chains[key])
  const base = { id: target.id, symbol: target.symbol, source: target.source }
  if (listed.length < 2) return { ...base, skip: 'not on two chosen chains' }
  // Every figure here is ETH: prices, spend, fees, gas and profit. A chain that pays in another gas
  // coin (MON, BNB, AVAX) would be compared and netted in the wrong unit, so it is left out
  const chains = listed.filter((key) => nativePair(key).kind === 'eth')
  if (chains.length < 2) {
    const others = listed.filter((key) => !chains.includes(key)).map((key) => `${LAUNCH_CHAINS[key].shortName} (${nativePair(key).symbol})`)
    return { ...base, skip: `the bot trades only between chains that pay in ETH, which leaves out ${others.join(', ')}` }
  }

  const prices = Object.fromEntries(await Promise.all(chains.map(async (key) => [key, await readPoolPrice(key, target.chains[key].pool).catch(() => 0n)])))
  const missing = chains.find((key) => prices[key] === 0n)
  if (missing) return { ...base, prices, skip: `no pool found on ${LAUNCH_CHAINS[missing].name}` }

  const byPrice = [...chains].sort((x, y) => (prices[x] < prices[y] ? -1 : prices[x] > prices[y] ? 1 : 0))
  const cheap = byPrice[0]
  const dear = byPrice[byPrice.length - 1]
  const gap = spreadBps(prices[cheap], prices[dear])
  const found = { ...base, cheap, dear, gapBps: gap, prices }
  const minGap = Number(settings.minGapBps)
  if (gap < minGap) return { ...found, skip: `gap ${gap / 100}% is under ${minGap / 100}%` }
  return found
}

/**
 * The best trade on one target right now, or why there is none. It buys on the cheapest chosen
 * chain with ETH and sells, on the dearest, the same number of coins the bot already holds there.
 * Net is ETH: what the sell returns at its slippage floor, less the ETH spent and both legs' gas.
 */
export async function scanTarget({ target, address, settings }) {
  const found = await priceGap(target, settings)
  if (found.skip) return found
  const { cheap, dear } = found

  const max = parseEther(String(settings.maxTradeEth))
  // Paper mode assumes a full trade's worth on both sides, so it shows what the bot would do before
  // the wallet holds anything; live it spends only what is really there
  const balances = settings.paper ? null : await readBotBalances(address, target)
  const reserve = parseEther(String(settings.reserveEth))
  const spendable = settings.paper ? max : balances[cheap].eth - reserve
  const held = settings.paper ? 2n ** 255n : balances[dear].balance
  // The bot's own wallet, not the one connected to the site: say so, since that is the usual mix-up
  if (spendable <= 0n) return { ...found, skip: `the bot wallet needs more than its ${settings.reserveEth} ETH gas reserve on ${LAUNCH_CHAINS[cheap].name} to buy` }
  if (held <= 0n) {
    return { ...found, skip: `the bot wallet holds no ${target.symbol} on ${LAUNCH_CHAINS[dear].name} to sell. Buy a first stock there in step 3, or send some to the bot's address` }
  }

  const buySide = target.chains[cheap]
  const sellSide = target.chains[dear]
  const [gasCheap, gasDear] = await Promise.all([publicClient(cheap).getGasPrice(), publicClient(dear).getGasPrice()])
  const candidates = []
  for (const ethIn of ladder(max < spendable ? max : spendable, Number(settings.steps))) {
    try {
      const bought = await quoteSwap(cheap, buySide.token, true, ethIn, buySide.pool)
      // Never sell more than it holds; selling what it just bought keeps its coin count level
      const sellAmount = bought.amountOut < held ? bought.amountOut : held
      if (sellAmount <= 0n) continue
      const sold = await quoteSwap(dear, sellSide.token, false, sellAmount, sellSide.pool)
      const gas = (bought.gasEstimate + GAS_OVERHEAD) * gasCheap + (sold.gasEstimate + GAS_OVERHEAD) * gasDear
      const proceeds = minimumOut(sold.amountOut, settings.slippagePercent)
      candidates.push({ ethIn, buyOut: bought.amountOut, sellAmount, sellOut: sold.amountOut, gas, net: proceeds - ethIn - gas })
    } catch {
      /* A size the curve cannot fill; the next one may */
    }
  }
  if (!candidates.length) return { ...found, skip: 'no size the two pools can fill' }
  const best = candidates.sort((x, y) => (y.net > x.net ? 1 : y.net < x.net ? -1 : 0))[0]
  const threshold = parseEther(String(settings.minProfitEth))
  return { ...found, ...best, target, profitable: best.net > threshold, threshold }
}

/** What a confirmed transaction cost in gas, in wei. */
export const gasPaid = (receipt) => (receipt.gasUsed ?? 0n) * (receipt.effectiveGasPrice ?? 0n)

/**
 * Sends one contract write with the bot's key: journalled first, never retried when unclear.
 * `onHash` hears the hash the moment the chain has it, so a caller can save it before the
 * receipt and pick the same transaction up again after a reload instead of sending it twice.
 */
export async function send(privateKey, key, label, request, { onHash } = {}) {
  const network = LAUNCH_CHAINS[key]
  const id = journal({ chainId: network.chain.id, label: `Bot: ${label}`, to: request.address, functionName: request.functionName })
  let hash
  try {
    hash = await walletClient(privateKey, key).writeContract(request)
  } catch (error) {
    updateJournal(id, { status: 'failed', error: error.shortMessage || error.message })
    throw new Error(`${label}: ${error.shortMessage || error.message}`)
  }
  updateJournal(id, { status: 'sent', hash })
  onHash?.(hash)
  let receipt
  try {
    receipt = await publicClient(key).waitForTransactionReceipt({ hash })
  } catch (error) {
    updateJournal(id, { status: 'unknown', error: error.shortMessage || error.message })
    const unclear = new Error(`${label}: sent, but its outcome could not be read. Check ${network.explorer}/tx/${hash} before running again.`)
    unclear.ambiguous = true
    throw unclear
  }
  updateJournal(id, { status: receipt.status === 'success' ? 'confirmed' : 'reverted', block: receipt.blockNumber.toString() })
  if (receipt.status !== 'success') throw new Error(`${label}: the transaction reverted`)
  return receipt
}

/** Lets the router spend a token through Permit2, capped and dated, only when it cannot already. Returns the gas it paid. */
export async function ensureSellAllowance(privateKey, key, token, amount) {
  const network = LAUNCH_CHAINS[key]
  const owner = privateKeyToAccount(privateKey).address
  const client = publicClient(key)
  let paid = 0n
  const allowance = await client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, SHARED.permit2] })
  if (allowance < amount) {
    paid += gasPaid(await send(privateKey, key, 'Allow Permit2', { address: token, abi: erc20Abi, functionName: 'approve', args: [SHARED.permit2, amount * 4n] }))
  }
  const [permitted, expiration] = await client.readContract({ address: SHARED.permit2, abi: permit2Abi, functionName: 'allowance', args: [owner, token, network.universalRouter] })
  const now = Math.floor(Date.now() / 1000)
  if (permitted < amount || expiration <= now + 600) {
    const until = BigInt(now + PERMIT_DAYS * 86_400)
    paid += gasPaid(await send(privateKey, key, 'Allow the router', {
      address: SHARED.permit2,
      abi: permit2Abi,
      functionName: 'approve',
      args: [token, network.universalRouter, amount * 4n, until < maxUint48 ? Number(until) : Number(maxUint48)],
    }))
  }
  return paid
}

export async function swap(privateKey, key, target, buy, amountIn, expectedOut, slippagePercent, label, { onHash } = {}) {
  const network = LAUNCH_CHAINS[key]
  const side = target.chains[key]
  const encoded = encodeSwap(side.token, buy, amountIn, minimumOut(expectedOut, slippagePercent), side.pool)
  const receipt = await send(privateKey, key, label, {
    address: network.universalRouter,
    abi: universalRouterAbi,
    functionName: 'execute',
    args: [encoded.commands, encoded.inputs, BigInt(Math.floor(Date.now() / 1000) + SWAP_DEADLINE_S)],
    value: encoded.value,
  }, { onHash })
  // Hup coins go on the record; the server checks the swap in the receipt first
  if (target.source === 'coin') {
    fetch('/api/v1/launchpad/trades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chainId: network.chain.id, txHash: receipt.transactionHash, token: side.token }),
    }).catch(() => {})
  }
  return receipt
}

/**
 * Runs both legs of a scanned opportunity at once: the buy on the cheap chain and the sell, from
 * the stock the bot already holds, on the dear one. They are on two chains, so they cannot be one
 * transaction; sent together they land about a block apart instead of one after the other. If one
 * leg fails the other may still land: the stock is then off by one trade, and the bot halts and
 * says which.
 */
export async function executeOpportunity(privateKey, opportunity, settings) {
  const { target, symbol, cheap, dear, ethIn, buyOut, sellAmount, sellOut } = opportunity
  await ensureSellAllowance(privateKey, dear, target.chains[dear].token, sellAmount)
  const [buy, sell] = await Promise.allSettled([
    swap(privateKey, cheap, target, true, ethIn, buyOut, settings.slippagePercent, `Buy ${symbol} on ${LAUNCH_CHAINS[cheap].name}`),
    swap(privateKey, dear, target, false, sellAmount, sellOut, settings.slippagePercent, `Sell ${symbol} on ${LAUNCH_CHAINS[dear].name}`),
  ])
  if (buy.status === 'fulfilled' && sell.status === 'fulfilled') return { buy: buy.value.transactionHash, sell: sell.value.transactionHash }

  const failed = [buy, sell].filter((leg) => leg.status === 'rejected').map((leg) => leg.reason)
  const error = new Error(
    failed.map((reason) => reason.message).join(' ') +
      (buy.status === 'fulfilled' ? ` The buy on ${LAUNCH_CHAINS[cheap].name} went through, so the bot now holds those ${symbol} there.` : '') +
      (sell.status === 'fulfilled' ? ` The sell on ${LAUNCH_CHAINS[dear].name} went through, so the bot holds that many fewer ${symbol} there.` : ''),
  )
  error.halt = true
  error.ambiguous = failed.some((reason) => reason.ambiguous)
  throw error
}

/** Room left above the gas reserve for one swap's gas on a chain, with a margin for a moving gas price. */
export async function swapGasCost(key, gasEstimate) {
  return (((gasEstimate + GAS_OVERHEAD) * (await publicClient(key).getGasPrice())) * 3n) / 2n
}

/**
 * Buys a first stock of a target on one chain, so the bot has something to sell there later. It
 * spends up to `ethAmount`, never the gas reserve or the gas the buy itself needs.
 */
export async function seedTarget(privateKey, target, key, ethAmount, settings) {
  const side = target.chains[key]
  const network = LAUNCH_CHAINS[key]
  const owner = privateKeyToAccount(privateKey).address
  const wanted = parseEther(String(ethAmount))
  const [balance, probe] = await Promise.all([publicClient(key).getBalance({ address: owner }), quoteSwap(key, side.token, true, wanted, side.pool)])
  const room = balance - parseEther(String(settings.reserveEth)) - (await swapGasCost(key, probe.gasEstimate))
  if (room <= 0n) {
    throw new Error(
      `The bot wallet has ${ethText(balance)} on ${network.name}: not enough for a buy above its ${settings.reserveEth} ETH gas reserve and gas. Send ETH to the bot's address in step 2, or lower the reserve in Settings.`,
    )
  }
  const amountIn = wanted < room ? wanted : room
  const quote = amountIn === wanted ? probe : await quoteSwap(key, side.token, true, amountIn, side.pool)
  return swap(privateKey, key, target, true, amountIn, quote.amountOut, settings.slippagePercent, `Seed ${target.symbol} on ${network.name}`)
}

/**
 * Sells every coin of a target the bot holds, on every chain it trades on, back to ETH. Chains go
 * one by one; a send whose outcome is unknown stops it there, as anywhere else.
 * @returns {Promise<Array<{key: string, amount: bigint, hash?: string, error?: string}>>}
 */
export async function sellAllTarget(privateKey, target, settings) {
  const owner = privateKeyToAccount(privateKey).address
  const balances = await readBotBalances(owner, target)
  const results = []
  for (const key of Object.keys(target.chains)) {
    const amount = balances[key]?.balance ?? 0n
    if (amount <= 0n) continue
    const side = target.chains[key]
    try {
      await ensureSellAllowance(privateKey, key, side.token, amount)
      const quote = await quoteSwap(key, side.token, false, amount, side.pool)
      const receipt = await swap(privateKey, key, target, false, amount, quote.amountOut, settings.slippagePercent, `Sell all ${target.symbol} on ${LAUNCH_CHAINS[key].name}`)
      results.push({ key, amount, hash: receipt.transactionHash })
    } catch (error) {
      if (error.ambiguous) throw error
      results.push({ key, amount, error: error.shortMessage || error.message })
    }
  }
  return results
}

/**
 * Checks a token before it is saved: on every chain it names, a contract at the address, an ERC-20
 * that answers, and an initialized native-ETH v4 pool with the given fee, spacing and hook. The
 * symbol and decimals come from the first chain.
 * @param {{source?: 'coin'|'custom', chains: Record<string, {token: string, fee: number, tickSpacing: number, hooks?: string}>}} draft
 * @returns {Promise<{id: string, source: string, symbol: string, name: string, decimals: number, chains: object}>}
 */
export async function validateToken(draft) {
  const keys = Object.keys(draft.chains).filter((key) => LAUNCH_CHAINS[key])
  if (keys.length < 2) throw new Error('Give the token on two chains or more')
  let identity = null
  const chains = {}
  for (const key of keys) {
    const network = LAUNCH_CHAINS[key]
    const entry = draft.chains[key]
    if (!isAddress(entry.token ?? '')) throw new Error(`${network.name}: that is not a token address`)
    if (entry.hooks && !isAddress(entry.hooks)) throw new Error(`${network.name}: the hook is not an address`)
    const fee = Number(entry.fee)
    const tickSpacing = Number(entry.tickSpacing)
    if (!Number.isInteger(fee) || fee < 0 || fee > 1_000_000) throw new Error(`${network.name}: the fee is in hundredths of a basis point, 0 to 1,000,000`)
    if (!Number.isInteger(tickSpacing) || tickSpacing < 1 || tickSpacing > 32_767) throw new Error(`${network.name}: tick spacing is 1 to 32,767`)

    const client = publicClient(key)
    const token = getAddress(entry.token)
    const code = await client.getCode({ address: token }).catch(() => undefined)
    if (!code || code === '0x') throw new Error(`${network.name}: no contract at ${token}`)
    const [symbol, name, decimals] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'name' }).catch(() => ''),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
    ]).catch(() => {
      throw new Error(`${network.name}: ${token} does not answer as an ERC-20 token`)
    })
    identity ??= { symbol, name, decimals: Number(decimals) }
    if (Number(decimals) !== identity.decimals) throw new Error(`${network.name}: the token has ${decimals} decimals, not ${identity.decimals} as on the first chain`)

    const normalized = { token, fee, tickSpacing, hooks: entry.hooks ? getAddress(entry.hooks) : zeroAddress }
    const price = await readPoolPrice(key, ethPoolKey(normalized)).catch(() => 0n)
    if (price === 0n) throw new Error(`${network.name}: no ETH pool for ${symbol} with that fee, tick spacing and hook`)
    chains[key] = normalized
  }
  return { id: Object.values(chains).map((chain) => chain.token.toLowerCase()).join(':'), source: draft.source ?? 'custom', ...identity, chains }
}

export const ethText = (wei) => `${Number(formatEther(wei < 0n ? -wei : wei)).toLocaleString('en', { maximumSignificantDigits: 4 })} ETH`
