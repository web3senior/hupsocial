// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/stocks/*.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { allocate, currentWeights, eligibleStocks, measureDrift, minFundingUsd, normalizeBrief, planTrades } from '@/lib/stocks/basket'

const sum = (weights) => weights.reduce((acc, weight) => acc + weight.bps, 0)

const stock = (ticker, themes = []) => ({ address: `0x${ticker.padEnd(40, '0')}`, ticker, themes })

test('allocate keeps every weight under the cap and sums to 10,000 with cash', () => {
  const picks = [
    { address: 'a', score: 10 },
    { address: 'b', score: 1 },
    { address: 'c', score: 1 },
    { address: 'd', score: 1 },
  ]
  const { weights, cashBps, forcedCashBps } = allocate(picks, { capBps: 3000, cashBps: 1000 })
  assert.equal(sum(weights) + cashBps, 10_000)
  assert.ok(weights.every((weight) => weight.bps <= 3000))
  assert.equal(weights.find((weight) => weight.address === 'a').bps, 3000)
  assert.equal(forcedCashBps, 0)
})

test('allocate sends what the cap cannot hold to cash', () => {
  const picks = [
    { address: 'a', score: 1 },
    { address: 'b', score: 1 },
  ]
  const { weights, cashBps, forcedCashBps } = allocate(picks, { capBps: 3000, cashBps: 1000 })
  assert.deepEqual(weights.map((weight) => weight.bps), [3000, 3000])
  assert.equal(cashBps, 4000)
  assert.equal(forcedCashBps, 3000)
})

test('allocate drops zero scores', () => {
  const { weights } = allocate([{ address: 'a', score: 0 }, { address: 'b', score: 2 }, { address: 'c', score: 2 }], { capBps: 6000, cashBps: 0 })
  assert.deepEqual(weights.map((weight) => weight.address), ['b', 'c'])
  assert.equal(sum(weights), 10_000)
})

test('normalizeBrief clamps limits and refuses an empty brief', () => {
  assert.ok(normalizeBrief({ issuer: 'coinbase' }).error)
  assert.ok(normalizeBrief({ themes: ['ai-chips'] }).error)
  const { brief } = normalizeBrief({ issuer: 'robinhood', themes: ['ai-chips', 'nope'], capBps: 99_999, exclude: '$tsla, nvda', include: ['NVDA'] })
  assert.deepEqual(brief.themes, ['ai-chips'])
  assert.equal(brief.capBps, 6000)
  assert.deepEqual(brief.exclude, ['TSLA'])
  assert.deepEqual(brief.include, ['NVDA'])
})

test('eligibleStocks reports unavailable stocks, thin themes and exclusions', () => {
  const universe = [stock('NVDA', ['ai-chips']), stock('AMD', ['ai-chips']), stock('TSLA', ['robotics', 'ev'])]
  const { brief } = normalizeBrief({ issuer: 'coinbase', themes: ['ai-chips', 'robotics', 'quantum'], include: ['ISRG'], exclude: ['TSLA'] })
  const { candidates, unmet } = eligibleStocks(universe, brief)
  assert.deepEqual(candidates.map((item) => item.ticker).sort(), ['AMD', 'NVDA'])
  const kinds = unmet.map((item) => `${item.kind}:${item.value}`)
  assert.ok(kinds.includes('stock:ISRG'))
  assert.ok(kinds.includes('theme:Quantum'))
  assert.ok(kinds.includes('theme:Robotics & autonomy'))
  assert.ok(kinds.includes('excluded:TSLA'))
})

test('measureDrift flags a holding that grew past the cap', () => {
  const targets = [{ address: 'a', bps: 3000 }, { address: 'b', bps: 3000 }, { address: 'c', bps: 3000 }]
  const { weights } = currentWeights([{ address: 'a', valueUsd: 380 }, { address: 'b', valueUsd: 260 }, { address: 'c', valueUsd: 260 }], 100)
  const drift = measureDrift(targets, weights, { capBps: 3000, bandBps: 500 })
  assert.deepEqual(drift.overCap, ['a'])
  assert.equal(drift.needsRebalance, true)
})

test('planTrades sells before buying and never spends cash it will not have', () => {
  const targets = [{ address: 'a', bps: 4500 }, { address: 'b', bps: 4500 }]
  const plan = planTrades({ targets, holdings: [{ address: 'a', valueUsd: 700 }, { address: 'b', valueUsd: 200 }], cashUsd: 100 })
  assert.deepEqual(plan.sells, [{ address: 'a', usd: 250 }])
  assert.deepEqual(plan.buys, [{ address: 'b', usd: 250 }])
  const first = planTrades({ targets, holdings: [], cashUsd: 0, newCashUsd: 100 })
  assert.equal(first.buys.reduce((acc, leg) => acc + leg.usd, 0), 90)
})

test('minFundingUsd makes the smallest holding a tradable leg, and the plan agrees', () => {
  // The basket that came back empty: six holdings, the smallest at 11.6%, funded with $4
  const targets = { weights: [2320, 2030, 1740, 1450, 1450, 1160].map((bps, index) => ({ address: `s${index}`, bps })), cashBps: 850 }
  const minimum = minFundingUsd(targets)
  assert.equal(minimum, 18)
  assert.equal(planTrades({ targets: targets.weights, holdings: [], cashUsd: 4 }).buys.length, 0)
  assert.equal(planTrades({ targets: targets.weights, holdings: [], cashUsd: minimum }).buys.length, 6)
})
