/**
 * @file app/api/v1/stocks/baskets/[id]/plan/route.js
 * @description The trades that bring a live basket back to its targets, as legs the browser
 * quotes and signs one by one: sells into the stablecoin first, then buys from it. The owner only.
 */

import { parseUnits } from 'viem'
import { issuerFor, minLegUsdOf } from '@/config/stocks'
import { minFundingUsd, planTrades } from '@/lib/stocks/basket'
import { readHoldings } from '@/lib/stocks/holdings'
import { fail, failFrom, ok, ownedBasket } from '@/lib/stocks/http'

export const runtime = 'nodejs'

// Stock markets close on weekends; the issuers' feeds hold Friday's close and pools drift thin
const isWeekend = (date = new Date()) => {
  const day = date.getUTCDay()
  return day === 6 || day === 0
}

const units = (amount, decimals) => parseUnits(amount.toFixed(Math.min(decimals, 8)), decimals)

export async function GET(request, { params }) {
  const { id } = await params
  const { basket, error } = await ownedBasket(request, id)
  if (error) return error
  if (basket.status !== 'active') return fail('Fund the basket first')

  try {
    const issuer = issuerFor(basket.issuer)
    const minLegUsd = minLegUsdOf(basket.issuer)
    const position = await readHoldings(basket)
    const plan = planTrades({ targets: basket.targets.weights, holdings: position.holdings.filter((holding) => holding.tradable), cashUsd: position.cashUsd, minLegUsd })
    const byAddress = new Map(position.holdings.map((holding) => [holding.address, holding]))

    const sells = plan.sells
      .map((leg) => {
        const holding = byAddress.get(leg.address)
        if (!holding?.price || !holding.raw) return null
        const wanted = units(leg.usd / holding.price, holding.decimals)
        const raw = BigInt(holding.raw)
        const amount = wanted > raw ? raw : wanted
        return amount > 0n ? { side: 'sell', address: leg.address, ticker: holding.ticker, usd: leg.usd, fromToken: leg.address, toToken: issuer.cash.address, fromAmount: amount.toString() } : null
      })
      .filter(Boolean)

    const buys = plan.buys.map((leg) => {
      const holding = byAddress.get(leg.address)
      return { side: 'buy', address: leg.address, ticker: holding?.ticker ?? '?', usd: leg.usd, fromToken: issuer.cash.address, toToken: leg.address, fromAmount: units(leg.usd, issuer.cash.decimals).toString() }
    })

    const warnings = []
    if (position.stale) warnings.push('Some balances could not be read, so this plan may be off. Try again in a minute.')
    if (isWeekend()) warnings.push('Stock markets are closed for the weekend. Prices hold at Friday\'s close and quotes can be wide.')
    if (position.walletCashUsd !== null && position.walletCashUsd + 0.01 < basket.cashUsd) {
      warnings.push(`Your wallet holds less ${issuer.cash.symbol} than this basket's cash reserve, so buys are planned from what is there.`)
    }
    const minimum = minFundingUsd(basket.targets, minLegUsd)
    if (!sells.length && !buys.length) {
      // Two different reasons for an empty plan, and they need different answers
      warnings.push(
        plan.totalUsd < minimum
          ? `This basket holds $${plan.totalUsd.toFixed(2)}, too little to split: the smallest holding would be under $${minLegUsd}. Add funds to reach at least $${minimum}.`
          : `Nothing to trade: every holding is within $${minLegUsd} of its target.`,
      )
    }

    return ok({ position, legs: [...sells, ...buys], totalUsd: plan.totalUsd, warnings, cash: issuer.cash })
  } catch (caught) {
    return failFrom(caught, 'plan')
  }
}
