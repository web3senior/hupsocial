import assert from 'node:assert/strict'
import test from 'node:test'
import { birthdayWithoutYear, formatBirthday, isBirthdayToday, readBirthdayChange } from '../../lib/birthday.js'

test('the year is left out', () => {
  assert.equal(birthdayWithoutYear('1990-05-04'), '05-04')
  assert.equal(birthdayWithoutYear('05-04'), '05-04')
  for (const none of [null, undefined, '', '0000-00-00', '1990', 'May 4 1990']) assert.equal(birthdayWithoutYear(none), null, String(none))
})

test('a birthday reads and falls on the same day, with a year or without', () => {
  for (const birthday of ['1990-05-04', '05-04']) {
    assert.equal(formatBirthday(birthday, 'en'), 'May 4')
    assert.equal(isBirthdayToday(birthday, new Date(2026, 4, 4, 0, 1)), true)
    assert.equal(isBirthdayToday(birthday, new Date(2026, 4, 4, 23, 59)), true)
    assert.equal(isBirthdayToday(birthday, new Date(2026, 4, 5)), false)
  }
  assert.equal(formatBirthday('02-29', 'en'), 'February 29')
  assert.equal(formatBirthday(null), null)
  assert.equal(isBirthdayToday(null), false)
})

test('an empty birthday changes nothing unless it is removed', () => {
  const change = (fields) => {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.set(name, value)
    return readBirthdayChange(body)
  }
  assert.equal(change({}), undefined)
  assert.equal(change({ birthday: '' }), undefined)
  assert.equal(change({ birthday: '1990-05-04' }), '1990-05-04')
  assert.equal(change({ removeBirthday: '1' }), null)
  assert.equal(change({ birthday: '1990-05-04', removeBirthday: '1' }), '1990-05-04')
})
