// The ticket's position: bridged coins carry their cost, so bridging alone neither gains nor loses.
//   node --import ./src/tests/launchpad/loader.mjs --test src/tests/launchpad/position.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chainEntryMarketCap, chainPositions, chainProfit, positionValue } from '@/lib/launchpad/position'

const ME = '0x00000000000000000000000000000000000000aa'
const OTHER = '0x00000000000000000000000000000000000000bb'
const E18 = 10n ** 18n
const coins = (n) => BigInt(n) * E18
const eth = (n) => BigInt(n) * E18

const buy = (chainKey, ethIn, coinsOut, at, trader = ME) => ({ chainKey, trader, side: 'buy', ethWei: String(ethIn), tokenWei: String(coinsOut), at })
const sell = (chainKey, ethOut, coinsIn, at, trader = ME) => ({ chainKey, trader, side: 'sell', ethWei: String(ethOut), tokenWei: String(coinsIn), at })
const bridge = (sourceKey, destKey, amount, at, status = 'delivered', sender = ME, receiver = ME) => ({ sourceKey, destKey, amountWei: String(amount), at, status, sender, receiver })

test('a delivered bridge moves average cost from source to destination', () => {
  const trades = [buy('base', eth(10), coins(100), 1)]
  const { chains, transit } = chainPositions(trades, [bridge('base', 'arbitrum', coins(40), 2)], ME)
  assert.equal(chains.base.costOut, eth(4))
  assert.equal(chains.arbitrum.costIn, eth(4))
  assert.equal(chains.arbitrum.coinsIn, coins(40))
  assert.equal(transit.length, 0)

  // Same price on both chains (0.1 ETH a coin): neither chain shows a gain or loss
  const markets = { base: { price: E18 / 10n }, arbitrum: { price: E18 / 10n } }
  const base = chainProfit(positionValue({ base: coins(60) }, markets), chains.base)
  const arbitrum = chainProfit(positionValue({ arbitrum: coins(40) }, markets), chains.arbitrum)
  assert.equal(base.profit, 0n)
  assert.equal(arbitrum.profit, 0n)
  assert.equal(arbitrum.cost, eth(4))
  // Entry on the destination is the cost the coins carried: 0.1 ETH a coin
  assert.equal(chainEntryMarketCap(chains.arbitrum, coins(1000)), eth(100))
})

test('sells before a bridge lower the cost that moves with it', () => {
  const trades = [buy('base', eth(10), coins(100), 1), sell('base', eth(8), coins(50), 2)]
  const { chains } = chainPositions(trades, [bridge('base', 'arbitrum', coins(50), 3)], ME)
  // 50 coins left at 0.1 ETH average: all 5 ETH of basis moves
  assert.equal(chains.base.costOut, eth(5))
  assert.equal(chains.arbitrum.costIn, eth(5))
  // Base keeps only the realized 3 ETH once its coins are gone
  assert.equal(chainProfit(0n, chains.base).profit, eth(3))
})

test('a transfer in flight is carried in transit; a failed one moves nothing', () => {
  const trades = [buy('base', eth(10), coins(100), 1)]
  const pending = chainPositions(trades, [bridge('base', 'arbitrum', coins(100), 2, 'sent')], ME)
  assert.deepEqual(pending.transit, [{ chainKey: 'arbitrum', coins: coins(100), cost: eth(10) }])
  assert.equal(pending.chains.arbitrum, undefined)
  assert.equal(pending.chains.base.costOut, eth(10))

  const failed = chainPositions(trades, [bridge('base', 'arbitrum', coins(100), 2, 'failed')], ME)
  assert.equal(failed.chains.base.costOut, 0n)
  assert.equal(failed.transit.length, 0)
})

test('only coins with a recorded cost carry one across', () => {
  // 30 coins bought, 100 bridged: the 70 extra came by plain transfer and carry nothing
  const trades = [buy('base', eth(3), coins(30), 1)]
  const { chains } = chainPositions(trades, [bridge('base', 'arbitrum', coins(100), 2)], ME)
  assert.equal(chains.arbitrum.costIn, eth(3))
})

test('bridges to or from someone else, and other wallets’ trades, stay out of the cost', () => {
  const trades = [buy('base', eth(10), coins(100), 1), buy('base', eth(99), coins(1), 1, OTHER)]
  const transfers = [
    bridge('base', 'arbitrum', coins(50), 2, 'delivered', ME, OTHER),
    bridge('arbitrum', 'base', coins(20), 3, 'delivered', OTHER, ME),
  ]
  const { chains, bought } = chainPositions(trades, transfers, ME)
  assert.equal(bought, eth(10))
  assert.equal(chains.base.costOut, eth(5))
  assert.equal(chains.base.costIn, 0n)
  assert.equal(chains.arbitrum, undefined)
})

test('events replay in time order, not list order', () => {
  // The bridge is listed first but happened after the buy
  const { chains } = chainPositions([buy('base', eth(10), coins(100), 5)], [bridge('base', 'arbitrum', coins(100), 9)], ME)
  assert.equal(chains.arbitrum.costIn, eth(10))
})

test('nothing recorded on a chain gives no profit figure', () => {
  assert.equal(chainProfit(eth(1), undefined), null)
  assert.deepEqual(chainPositions([], [], undefined), { chains: {}, transit: [], bought: 0n })
})
