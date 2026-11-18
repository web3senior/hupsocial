/**
 * @file lib/stocks/basket.js
 * @description The arithmetic of a stock basket: reading a brief, choosing what is eligible,
 * turning scores into capped weights, measuring drift, and planning the trades that close it.
 *
 * Pure and shared: the server runs it to check what the model proposed, and the browser runs the
 * same functions to preview a change before asking. The model only scores and explains — every
 * limit the owner set (the per-company cap, the cash reserve, the exclusions, the universe
 * itself) is applied here, so no reply can talk its way past one.
 *
 * Weights are integer basis points of the basket's total value, cash included, and always sum to
 * exactly 10,000.
 */

import { BASKET_LIMITS, ISSUER_KEYS, REBALANCE_CADENCES, THEME_IDS, themeFor } from '@/config/stocks'

const TOTAL_BPS = 10_000

const clampInt = (value, min, max, fallback) => {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback
}

const tickerList = (value) =>
  [
    ...new Set(
      (Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/))
        .map((ticker) => String(ticker).trim().toUpperCase().replace(/^\$/, ''))
        .filter((ticker) => /^[A-Z][A-Z0-9.]{0,9}$/.test(ticker)),
    ),
  ].slice(0, 20)

/**
 * A brief as the owner typed it, reduced to known fields within the limits.
 * @returns {{brief: object|null, error: string|null}}
 */
export const normalizeBrief = (input = {}) => {
  const issuer = ISSUER_KEYS.includes(input.issuer) ? input.issuer : null
  if (!issuer) return { brief: null, error: 'Choose an issuer: Coinbase, Robinhood, Binance or Ondo' }

  const themes = [...new Set((Array.isArray(input.themes) ? input.themes : []).filter((id) => THEME_IDS.includes(id)))].slice(0, 6)
  const interests = String(input.interests ?? '').replace(/\s+/g, ' ').trim().slice(0, BASKET_LIMITS.maxBriefChars)
  const include = tickerList(input.include)
  const exclude = tickerList(input.exclude).filter((ticker) => !include.includes(ticker))
  if (!themes.length && !include.length && !interests) return { brief: null, error: 'Pick a theme, name a stock, or say what you are into' }

  const amountUsd = Number(input.amountUsd)
  return {
    brief: {
      issuer,
      themes,
      interests,
      include,
      exclude,
      capBps: clampInt(input.capBps, BASKET_LIMITS.minCapBps, BASKET_LIMITS.maxCapBps, BASKET_LIMITS.defaultCapBps),
      cashBps: clampInt(input.cashBps, 0, BASKET_LIMITS.maxCashBps, BASKET_LIMITS.defaultCashBps),
      maxHoldings: clampInt(input.maxHoldings, BASKET_LIMITS.minHoldings, BASKET_LIMITS.maxHoldings, 6),
      bandBps: clampInt(input.bandBps, BASKET_LIMITS.minBandBps, BASKET_LIMITS.maxBandBps, BASKET_LIMITS.defaultBandBps),
      cadence: REBALANCE_CADENCES.includes(input.cadence) ? input.cadence : 'weekly',
      amountUsd: Number.isFinite(amountUsd) && amountUsd > 0 ? Math.min(Math.round(amountUsd * 100) / 100, 1_000_000) : 0,
      // Set when the AI filled the brief from the owner's words (lib/stocks/research.js interpretBrief)
      read: input.read === true,
      risk: ['careful', 'balanced', 'bold'].includes(input.risk) ? input.risk : null,
    },
    error: null,
  }
}

/**
 * The stocks a brief can choose from, and what it asked for that the universe can't give.
 * Free-text interests are left to the model, which may only pick from `candidates` or the rest
 * of the universe minus exclusions; themes and named tickers are resolved here.
 * @param {object[]} universe The issuer's tradable stocks.
 * @param {object} brief A normalized brief.
 * @returns {{candidates: object[], pool: object[], unmet: {kind: string, value: string, reason: string}[]}}
 */
export const eligibleStocks = (universe, brief) => {
  const excluded = new Set(brief.exclude)
  const pool = universe.filter((stock) => !excluded.has(stock.ticker))
  const byTicker = new Map(pool.map((stock) => [stock.ticker, stock]))
  const unmet = []

  for (const ticker of brief.include) {
    if (!byTicker.has(ticker)) {
      unmet.push({ kind: 'stock', value: ticker, reason: `${ticker} is not tradable as a tokenized stock on this issuer right now` })
    }
  }

  const themed = new Map()
  for (const id of brief.themes) {
    const theme = themeFor(id)
    const matches = pool.filter((stock) => stock.themes.includes(id))
    if (!matches.length) {
      unmet.push({ kind: 'theme', value: theme?.label ?? id, reason: `No ${theme?.label ?? id} stocks are tradable on this issuer right now` })
    } else if (matches.length < 2) {
      unmet.push({ kind: 'theme', value: theme?.label ?? id, reason: `Only one ${theme?.label ?? id} stock is tradable here, so this theme can't be diversified` })
    }
    for (const stock of matches) themed.set(stock.address, stock)
  }

  for (const ticker of brief.exclude) {
    if (!universe.some((stock) => stock.ticker === ticker)) continue
    // Worth saying only when the exclusion actually removed something the brief would have used
    const wasThemed = brief.themes.some((id) => themeFor(id)?.tickers.includes(ticker))
    if (wasThemed) unmet.push({ kind: 'excluded', value: ticker, reason: `${ticker} fits your themes but you excluded it` })
  }

  const named = brief.include.map((ticker) => byTicker.get(ticker)).filter(Boolean)
  const candidates = [...new Map([...named, ...themed.values()].map((stock) => [stock.address, stock])).values()]
  return { candidates, pool, unmet }
}

/**
 * Integer bps from fractional shares, summing exactly to `total` (largest remainder).
 * @param {number[]} shares Non-negative numbers.
 */
const toBps = (shares, total) => {
  const sum = shares.reduce((acc, value) => acc + value, 0)
  if (sum <= 0 || total <= 0) return shares.map(() => 0)
  const exact = shares.map((value) => (value / sum) * total)
  const floors = exact.map(Math.floor)
  let left = total - floors.reduce((acc, value) => acc + value, 0)
  const order = exact.map((value, index) => [value - floors[index], index]).sort((a, b) => b[0] - a[0])
  for (const [, index] of order) {
    if (left <= 0) break
    floors[index] += 1
    left -= 1
  }
  return floors
}

/**
 * Scores into capped weights. Each pick's share of the invested part follows its score; any pick
 * over the cap is held at the cap and its excess is spread over the rest, again by score, until
 * nothing is over. When the picks are too few to absorb the invested part under the cap (three
 * picks at a 30% cap can hold 90% at most), the remainder goes to cash and `forcedCashBps` says
 * how much.
 * @param {{address: string, score: number}[]} picks Scores above zero; order is kept.
 * @param {{capBps: number, cashBps: number}} limits
 * @returns {{weights: {address: string, bps: number}[], cashBps: number, forcedCashBps: number}}
 */
export const allocate = (picks, { capBps, cashBps }) => {
  const live = picks.filter((pick) => Number(pick.score) > 0)
  const investable = TOTAL_BPS - cashBps
  if (!live.length) return { weights: [], cashBps: TOTAL_BPS, forcedCashBps: investable }

  const shares = new Array(live.length).fill(0)
  const capped = new Array(live.length).fill(false)
  let remaining = investable
  // Each pass caps at least one more pick or finishes, so this ends within live.length passes
  for (let pass = 0; pass <= live.length; pass += 1) {
    const open = live.map((pick, index) => (capped[index] ? 0 : Number(pick.score)))
    const openSum = open.reduce((acc, value) => acc + value, 0)
    if (openSum <= 0 || remaining <= 0) break
    let overflow = false
    for (let index = 0; index < live.length; index += 1) {
      if (capped[index]) continue
      const share = (open[index] / openSum) * remaining
      if (share > capBps) {
        capped[index] = true
        shares[index] = capBps
        overflow = true
      }
    }
    remaining = investable - shares.reduce((acc, value, index) => acc + (capped[index] ? value : 0), 0)
    if (!overflow) {
      for (let index = 0; index < live.length; index += 1) {
        if (!capped[index]) shares[index] = (open[index] / openSum) * remaining
      }
      remaining = 0
      break
    }
  }

  const invested = Math.min(investable, Math.floor(shares.reduce((acc, value) => acc + value, 0) + 1e-6))
  const bps = toBps(shares, invested).map((value) => Math.min(value, capBps))
  const placed = bps.reduce((acc, value) => acc + value, 0)
  return {
    weights: live.map((pick, index) => ({ address: pick.address, bps: bps[index] })).filter((weight) => weight.bps > 0),
    cashBps: TOTAL_BPS - placed,
    forcedCashBps: Math.max(0, investable - placed),
  }
}

/**
 * Current weights from holdings valued in USD.
 * @param {{address: string, valueUsd: number}[]} holdings
 * @param {number} cashUsd
 * @returns {{weights: Map<string, number>, cashBps: number, totalUsd: number}}
 */
export const currentWeights = (holdings, cashUsd) => {
  const totalUsd = holdings.reduce((acc, holding) => acc + (holding.valueUsd || 0), 0) + (cashUsd || 0)
  const weights = new Map()
  if (totalUsd <= 0) return { weights, cashBps: TOTAL_BPS, totalUsd: 0 }
  for (const holding of holdings) weights.set(holding.address, Math.round(((holding.valueUsd || 0) / totalUsd) * TOTAL_BPS))
  return { weights, cashBps: Math.round(((cashUsd || 0) / totalUsd) * TOTAL_BPS), totalUsd }
}

/**
 * How far each holding sits from its target, and which sit over the owner's cap.
 * @param {{address: string, bps: number}[]} targets
 * @param {Map<string, number>} current Address → bps.
 * @param {{capBps: number, bandBps: number}} limits
 * @returns {{rows: {address: string, targetBps: number, currentBps: number, driftBps: number}[], maxDriftBps: number, overCap: string[], needsRebalance: boolean}}
 */
export const measureDrift = (targets, current, { capBps, bandBps }) => {
  const addresses = new Set([...targets.map((target) => target.address), ...current.keys()])
  const targetOf = new Map(targets.map((target) => [target.address, target.bps]))
  const rows = [...addresses].map((address) => {
    const targetBps = targetOf.get(address) ?? 0
    const currentBps = current.get(address) ?? 0
    return { address, targetBps, currentBps, driftBps: currentBps - targetBps }
  })
  const maxDriftBps = rows.reduce((acc, row) => Math.max(acc, Math.abs(row.driftBps)), 0)
  const overCap = rows.filter((row) => row.currentBps > capBps && row.targetBps > 0).map((row) => row.address)
  return { rows, maxDriftBps, overCap, needsRebalance: maxDriftBps > bandBps || overCap.length > 0 }
}

/**
 * The trades that move holdings to their targets: sells into cash first, so the buys after them
 * are funded, then buys from cash. A leg under the minimum is dropped — the drift it would close
 * costs more in gas than it is worth. `newCashUsd` adds money to the basket (a first buy, or a
 * top-up) before targets are applied.
 * @param {{targets: {address: string, bps: number}[], holdings: {address: string, valueUsd: number}[], cashUsd: number, newCashUsd?: number, minLegUsd?: number}} input
 * @returns {{sells: {address: string, usd: number}[], buys: {address: string, usd: number}[], totalUsd: number}}
 */
export const planTrades = ({ targets, holdings, cashUsd, newCashUsd = 0, minLegUsd = BASKET_LIMITS.minLegUsd }) => {
  const held = new Map(holdings.map((holding) => [holding.address, holding.valueUsd || 0]))
  const totalUsd = [...held.values()].reduce((acc, value) => acc + value, 0) + (cashUsd || 0) + (newCashUsd || 0)
  const targetOf = new Map(targets.map((target) => [target.address, target.bps]))
  const addresses = new Set([...held.keys(), ...targetOf.keys()])

  const sells = []
  const buys = []
  for (const address of addresses) {
    const want = ((targetOf.get(address) ?? 0) / TOTAL_BPS) * totalUsd
    const delta = want - (held.get(address) ?? 0)
    const usd = Math.round(Math.abs(delta) * 100) / 100
    if (usd < minLegUsd) continue
    ;(delta < 0 ? sells : buys).push({ address, usd })
  }

  // Buys can't spend more than the cash there will be once the sells land
  const available = (cashUsd || 0) + (newCashUsd || 0) + sells.reduce((acc, leg) => acc + leg.usd, 0)
  const wanted = buys.reduce((acc, leg) => acc + leg.usd, 0)
  if (wanted > available && wanted > 0) {
    const scale = available / wanted
    for (const leg of buys) leg.usd = Math.floor(leg.usd * scale * 100) / 100
  }

  return {
    sells: sells.sort((a, b) => b.usd - a.usd),
    buys: buys.filter((leg) => leg.usd >= minLegUsd).sort((a, b) => b.usd - a.usd),
    totalUsd,
  }
}

/**
 * The least money that buys every holding: the smallest target must still come to a leg worth
 * trading. Below this the planner drops legs and the basket can't be bought as designed.
 * @param {{weights: {bps: number}[]}} targets
 * @returns {number} Whole dollars.
 */
export const minFundingUsd = (targets, minLegUsd = BASKET_LIMITS.minLegUsd) => {
  const smallest = Math.min(...(targets?.weights ?? []).map((weight) => weight.bps).filter((bps) => bps > 0))
  if (!Number.isFinite(smallest)) return minLegUsd * 2
  return Math.ceil((minLegUsd * TOTAL_BPS) / smallest)
}

/** "12.5%" from bps. */
export const bpsLabel = (bps) => `${(Number(bps || 0) / 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
