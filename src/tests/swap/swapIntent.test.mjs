// pnpm swap:test
import assert from 'node:assert/strict'
import test from 'node:test'
import { readSwapIntent, swapPath } from '../../lib/swapIntent.js'

test('either direction reads, whatever the case, and one coin is enough', () => {
  const intent = readSwapIntent({ from: 'eth', to: '$lyx', amount: 0.1 })
  assert.deepEqual(intent, { from: 'ETH', to: 'LYX', amount: '0.1' })
  assert.equal(swapPath(intent), '/swap?from=ETH&to=LYX&amount=0.1')
  assert.deepEqual(readSwapIntent({ from: 'LYX' }), { from: 'LYX', to: 'ETH', amount: null })
  assert.deepEqual(readSwapIntent({ to: 'LYX' }), { from: 'ETH', to: 'LYX', amount: null })
})

test('any other coin is refused, not guessed', () => {
  assert.match(readSwapIntent({ from: 'LYX', to: 'USDC' }).error, /USDC/)
  assert.ok(readSwapIntent({ from: '0x1111111111111111111111111111111111111111', to: 'LYX' }).error)
  assert.ok(readSwapIntent({ from: 'LYX', to: 'lyx' }).error)
  assert.ok(readSwapIntent({}).error)
})

test('an amount that is not a plain positive number is left for the member to type', () => {
  for (const amount of ['all', '-5', '0', '1e9', '', null, '5; drop']) assert.equal(readSwapIntent({ from: 'LYX', to: 'ETH', amount }).amount, null, String(amount))
  assert.equal(readSwapIntent({ from: 'LYX', to: 'ETH', amount: '1,500.5' }).amount, '1500.5')
})
