import test from 'node:test'
import assert from 'node:assert/strict'
import { isLaunchCreator, sustainedMilestones, updateText } from '../../lib/launchpad/retentionPolicy.js'

const now = Date.parse('2026-11-01T12:00:00Z')
const launch = { creator: '0xAbC' }
const samples = (priceWei = '50000000000') => [9000, 7200, 5400, 3600, 1800, 60].map((seconds, i) => ({
  at: now / 1000 - seconds,
  trader: `wallet-${i}`,
  priceWei,
}))

test('creator identity is case insensitive and requires a wallet', () => {
  assert.equal(isLaunchCreator(launch, '0xabc'), true)
  assert.equal(isLaunchCreator(launch, null), false)
  assert.equal(isLaunchCreator(launch, '0xdef'), false)
})

test('update validation trims content and rejects blank or oversized updates', () => {
  assert.equal(updateText('  progress\nسلام‌دنیا  '), 'progress\nسلام‌دنیا')
  for (const invalid of [null, {}, '', '   ', 'x'.repeat(2001)]) assert.equal(updateText(invalid), null)
  assert.equal(updateText('x'.repeat(2000)).length, 2000)
})

test('sustained trading qualifies at exact thresholds and prioritizes larger milestones', () => {
  assert.deepEqual(sustainedMilestones(launch, samples(), 2000, now).map((item) => item.key), ['cap-100k', 'graduation'])
  assert.deepEqual(sustainedMilestones(launch, samples('500000000000'), 2000, now).map((item) => item.key), ['cap-1m', 'cap-100k', 'graduation'])
})

test('a spike, low sample, stale trade, short history or concentrated traders cannot qualify', () => {
  const cases = [
    samples().slice(-1),
    samples().map((row, i) => i === 2 ? { ...row, priceWei: '1' } : row),
    samples().map((row) => ({ ...row, at: row.at - 3600 })),
    samples().map((row) => ({ ...row, at: Math.max(row.at, now / 1000 - 1800) })),
    samples().map((row) => ({ ...row, trader: 'one-wallet' })),
  ]
  for (const trades of cases) assert.deepEqual(sustainedMilestones(launch, trades, 2000, now), [])
})

test('missing USD price does not invent a USD milestone or block ETH graduation', () => {
  assert.deepEqual(sustainedMilestones(launch, samples('10000000000'), null, now).map((item) => item.key), ['graduation'])
  assert.deepEqual(sustainedMilestones(launch, samples(), Infinity, now).map((item) => item.key), ['graduation'])
})

test('future samples are excluded and sample order does not affect qualification', () => {
  const trades = samples().reverse()
  trades.push({ at: now / 1000 + 100, priceWei: '1', trader: 'future' })
  assert.deepEqual(sustainedMilestones(launch, trades, 2000, now).map((item) => item.key), ['cap-100k', 'graduation'])
})
