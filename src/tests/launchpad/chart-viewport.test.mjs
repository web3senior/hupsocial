import assert from 'node:assert/strict'
import test from 'node:test'
import { captureChartWindow, remapChartViewport, restoreChartWindow } from '@/lib/launchpad/chartViewport'

test('keeps the visible time window when switching from minute to five-minute candles', () => {
  const previous = { times: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600], seconds: 60, range: { from: 2, to: 8 } }
  assert.deepEqual(remapChartViewport(previous, [0, 300, 600], 300), { from: 0.4, to: 1.6 })
})

test('preserves panning into empty space beyond a sparse market', () => {
  const previous = { times: [1000], seconds: 60, range: { from: -10, to: 20 } }
  assert.deepEqual(remapChartViewport(previous, [1000], 1), { from: -600, to: 1200 })
})

test('new trades do not pull a historical viewport to the latest candle', () => {
  const previous = { times: [0, 60, 120], seconds: 60, range: { from: 0, to: 1 } }
  assert.deepEqual(remapChartViewport(previous, [0, 60, 120, 180], 60), { from: 0, to: 1 })
})

test('uninitialized and empty charts use their initial fit', () => {
  assert.equal(remapChartViewport(null, [0], 60), null)
  assert.equal(remapChartViewport({ times: [], range: { from: 0, to: 1 }, seconds: 60 }, [0], 60), null)
})

test('switching chains preserves the same time window despite different trade timestamps', () => {
  const previous = { view: 'base', times: [0, 60, 120], seconds: 60, range: { from: 1, to: 2 } }
  assert.deepEqual(remapChartViewport(previous, [30, 90, 150], 60), { from: 0.5, to: 1.5 })
  assert.deepEqual(remapChartViewport(previous, [90], 60), { from: -0.5, to: 0.5 })
})

test('switching from a chain to combined timestamps retains the historical window', () => {
  const previous = { view: 'robinhood', times: [0, 120], seconds: 60, range: { from: 0, to: 1 } }
  assert.deepEqual(remapChartViewport(previous, [0, 60, 120, 180], 60), { from: 0, to: 2 })
})

test('stored windows round-trip without storing all historical candles', () => {
  const snapshot = { times: [0, 60, 300], seconds: 60, range: { from: -2, to: 3 } }
  const saved = JSON.parse(JSON.stringify(captureChartWindow(snapshot)))
  assert.deepEqual(saved, { from: -120, to: 360 })
  assert.deepEqual(restoreChartWindow(saved, snapshot.times, 60), snapshot.range)
})

test('invalid persisted time windows cannot change the chart range', () => {
  assert.equal(restoreChartWindow({ from: 100, to: 0 }, [0, 60], 60), null)
  assert.equal(restoreChartWindow({ from: null, to: 100 }, [0, 60], 60), null)
})
