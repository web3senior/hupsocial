// Run: node --import ./src/tests/achievements/loader.mjs --test src/tests/island-event-guests.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'

const { listEvents } = await import('@/lib/islandEvents')

const HOST = '0x1111111111111111111111111111111111111111'
const wallet = (n) => `0x${n.toString(16).padStart(40, '0')}`
const later = Math.floor(Date.now() / 1000) + 3600

// Just enough of a pool for listEvents: no reminders due, two events, their RSVPs in order
const fakeDb = (rsvps) => ({
  execute: async (sql) => {
    if (sql.includes('reminded_at IS NULL')) return [[]]
    return [[
      { id: 1, plot_id: 3, host_address: HOST, kind: 'party', title: 'A', about: '', starts_at: later, ends_at: later + 3600, access: 'open', going: 1 + rsvps.filter((r) => r.event_id === 1 && r.wallet_address !== HOST).length },
      { id: 2, plot_id: 4, host_address: HOST, kind: 'party', title: 'B', about: '', starts_at: later, ends_at: later + 3600, access: 'open', going: 1 },
    ]]
  },
  query: async (sql) => (sql.includes('event_id, wallet_address FROM island_event_rsvps WHERE event_id IN') ? [rsvps] : [[]]),
})

test('each event names its guests in order, without the host', async () => {
  const rsvps = [{ event_id: 1, wallet_address: HOST }, { event_id: 1, wallet_address: wallet(5) }, { event_id: 1, wallet_address: wallet(6) }, { event_id: 2, wallet_address: HOST }]
  const { events } = await listEvents(fakeDb(rsvps), null)
  assert.deepEqual(events[0].guests, [wallet(5), wallet(6)])
  assert.deepEqual(events[1].guests, [])
  assert.equal(events[0].going, 3)
})

test('a crowded event names its first 30 guests', async () => {
  const rsvps = Array.from({ length: 45 }, (_, i) => ({ event_id: 1, wallet_address: wallet(100 + i) }))
  const { events } = await listEvents(fakeDb(rsvps), null)
  assert.equal(events[0].guests.length, 30)
  assert.equal(events[0].guests[0], wallet(100))
  assert.equal(events[0].going, 46)
})
