import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PRESETS, parseInstantPresets, readInstantPresets, saveInstantPresets } from '@/lib/launchpad/instantPresets'

test('buy and sell presets persist independently, including decimal buys', (t) => {
  let saved = null
  const original = globalThis.window
  globalThis.window = { localStorage: { getItem: () => saved, setItem: (_, value) => { saved = value } }, dispatchEvent: () => {} }
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original })
  saveInstantPresets('buy', [0.5, 5, 10])
  saveInstantPresets('sell', [10, 75, 100])
  assert.deepEqual(parseInstantPresets(readInstantPresets()), { buy: [0.5, 5, 10], sell: [10, 75, 100] })
  assert.throws(() => saveInstantPresets('sell', [10, 75, 101]))
})

test('invalid or corrupted settings fall back to safe defaults', () => {
  assert.deepEqual(parseInstantPresets('{'), DEFAULT_PRESETS)
  assert.deepEqual(parseInstantPresets(JSON.stringify({ buy: [-1, 0, 25], sell: [10.5, 50, 100] })), DEFAULT_PRESETS)
})
