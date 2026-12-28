// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/schedule/*.test.mjs
process.env.TZ = 'America/New_York'

import assert from 'node:assert/strict'
import test from 'node:test'
import { fieldsFromDate, inAnHour, quickTimes, unixFromFields } from '@/lib/scheduleTimes'

const names = (now) => quickTimes(now).map(({ id }) => id)

test('a weekday afternoon offers tonight, tomorrow and Monday', () => {
  const now = new Date(2026, 11, 29, 14, 2)
  const picks = quickTimes(now)
  assert.deepEqual(picks.map(({ label }) => label), ['In 1 hour', 'Tonight', 'Tomorrow morning', 'Monday morning'])
  assert.deepEqual(picks.map(({ date }) => fieldsFromDate(date)), [
    { day: '2026-12-29', time: '15:05' },
    { day: '2026-12-29', time: '20:00' },
    { day: '2026-12-30', time: '09:00' },
    { day: '2027-01-04', time: '09:00' },
  ])
  assert.deepEqual(picks.map(({ isSoon }) => isSoon), [true, true, true, false])
})

test('there are always four, soonest first, all at least an hour away', () => {
  for (let hour = 0; hour < 24 * 8; hour += 1) {
    const now = new Date(2026, 11, 27, hour, 37)
    const picks = quickTimes(now)
    assert.equal(picks.length, 4, now.toString())
    assert.equal(new Set(picks.map(({ date }) => date.getTime())).size, 4, now.toString())
    assert.ok(picks.every(({ date }) => date - now >= 60 * 60 * 1000), now.toString())
    assert.deepEqual([...picks].sort((a, b) => a.date - b.date), picks, now.toString())
  }
})

test('tomorrow is never called by its weekday, and before dawn the morning is today’s', () => {
  assert.ok(!names(new Date(2026, 11, 27, 14)).includes('monday')) // a Sunday
  assert.ok(!names(new Date(2027, 0, 1, 22)).includes('saturday')) // a Friday
  assert.ok(!names(new Date(2026, 11, 29, 19)).includes('tonight')) // an hour before it
  const night = quickTimes(new Date(2026, 11, 29, 2)).find(({ id }) => id === 'morning')
  assert.equal(night.label, 'This morning')
  assert.deepEqual(fieldsFromDate(night.date), { day: '2026-12-29', time: '09:00' })
})

test('an hour from now lands on five minutes, across midnight too', () => {
  assert.deepEqual(fieldsFromDate(inAnHour(new Date(2026, 11, 31, 23, 58))), { day: '2027-01-01', time: '01:00' })
  assert.deepEqual(fieldsFromDate(inAnHour(new Date(2026, 11, 29, 14, 0))), { day: '2026-12-29', time: '15:00' })
})

test('the fields name one moment in the viewer’s zone', () => {
  const unix = unixFromFields({ day: '2026-12-29', time: '09:00' })
  assert.equal(new Date(unix * 1000).toISOString(), '2026-12-29T14:00:00.000Z')
  assert.deepEqual(fieldsFromDate(new Date(unix * 1000)), { day: '2026-12-29', time: '09:00' })
  // 2:30 does not exist on 14 March 2027 in New York
  assert.deepEqual(fieldsFromDate(new Date(unixFromFields({ day: '2027-03-14', time: '02:30' }) * 1000)), { day: '2027-03-14', time: '03:30' })
  assert.equal(unixFromFields({ day: '', time: '09:00' }), null)
  assert.equal(unixFromFields({ day: '2026-12-29', time: '' }), null)
})
