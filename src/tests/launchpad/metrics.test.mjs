import test from 'node:test'
import assert from 'node:assert/strict'
import { marketCapUsd, metricUsd, volumeUsd } from '../../lib/launchpad/metrics.js'

test('missing trade or exchange price remains unknown', () => {
  assert.equal(marketCapUsd({}, 2000), null)
  assert.equal(marketCapUsd({ lastPriceWei: '1' }, null), null)
  assert.equal(volumeUsd({}, null), null)
  assert.equal(metricUsd(null), 'Unavailable')
})

test('market cap multiplies whole token price by worldwide supply', () => {
  assert.equal(marketCapUsd({ lastPriceWei: '1000000000' }, 2000), 2000)
  assert.equal(volumeUsd({ volume24hWei: '1500000000000000000' }, 2000), 3000)
  assert.equal(volumeUsd({ volume24hWei: '0' }, 2000), 0)
})
