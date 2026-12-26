import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatClock, chatDay, isSameChatDay } from '@/lib/chatTime'

// Built from local parts, so the answers hold in whatever time zone the tests run
const at = (year, month, day, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime()
const NOW = at(2026, 12, 26, 9, 30)

test('near days are named in words, by the calendar rather than by hours', () => {
  assert.equal(chatDay(at(2026, 12, 26, 0, 1), NOW, 'en-US'), 'Today')
  // Ten hours ago, but the day before
  assert.equal(chatDay(at(2026, 12, 25, 23, 30), NOW, 'en-US'), 'Yesterday')
  assert.equal(chatDay(at(2026, 12, 24), NOW, 'en-US'), 'Thursday')
  assert.equal(chatDay(at(2026, 12, 20), NOW, 'en-US'), 'Sunday')
})

test('a weekday is never used for a day a week or more away', () => {
  assert.equal(chatDay(at(2026, 12, 19), NOW, 'en-US'), 'Dec 19')
  assert.equal(chatDay(at(2025, 12, 26), NOW, 'en-US'), 'Dec 26, 2025')
})

test('a line stamped slightly in the future is still today', () => {
  assert.equal(chatDay(NOW + 5_000, NOW, 'en-US'), 'Today')
  assert.equal(chatDay(at(2026, 12, 27, 0, 0), at(2026, 12, 26, 23, 59), 'en-US'), 'Today')
})

test('days follow the reader’s language', () => {
  assert.equal(chatDay(NOW, NOW, 'es'), 'Hoy')
  assert.equal(chatDay(at(2026, 12, 25), NOW, 'tr'), 'Dün')
})

test('the time and the day boundary', () => {
  assert.equal(chatClock(at(2026, 12, 26, 18, 52), 'en-US').replace(/\s/g, ' '), '6:52 PM')
  assert.equal(chatClock(Number.NaN, 'en-US'), '')
  assert.equal(isSameChatDay(at(2026, 12, 25, 23, 59), at(2026, 12, 26, 0, 1)), false)
  assert.equal(isSameChatDay(at(2026, 12, 26, 0, 0), at(2026, 12, 26, 23, 59)), true)
})
