import assert from 'node:assert/strict'
import test from 'node:test'
import { chartViewKey, readChartViews, writeChartViews } from '@/lib/launchpad/chartViewState'

test('separate tokens, chains and intervals retain independent windows after reload', (t) => {
  const values = new Map()
  const original = globalThis.window
  globalThis.window = { localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } }
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original })
  const views = {
    [chartViewKey('base', 60, 'price')]: { from: 100, to: 200 },
    [chartViewKey('base', 300, 'price')]: { from: 500, to: 900 },
    [chartViewKey('robinhood', 60, 'price')]: { from: 800, to: 1000 },
  }
  writeChartViews('0xAB', views)
  writeChartViews('0xCD', { [chartViewKey('all', 60, 'mcap')]: { from: 1, to: 2 } })
  assert.deepEqual(readChartViews('0xab'), views)
  assert.notDeepEqual(readChartViews('0xCD'), views)
})

test('corrupt saved data and unavailable storage fall back without crashing', (t) => {
  const original = globalThis.window
  globalThis.window = { localStorage: { getItem: () => '{', setItem: () => { throw new Error('storage blocked') } } }
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original })
  assert.deepEqual(readChartViews('token'), {})
  assert.doesNotThrow(() => writeChartViews('token', {}))
})
