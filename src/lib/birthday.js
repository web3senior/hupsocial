/**
 * @file lib/birthday.js
 * @description A birthday is shown as a day and a month. The year is stored and never sent to anyone:
 * profiles are public, and nothing in a read of one says who is asking.
 */

const MONTH_AND_DAY = /(?:^|-)(\d{2})-(\d{2})$/

/** Month and day of `1990-05-04` or `05-04`. A copy from before the year was left out may still be cached. */
const monthAndDay = (birthday) => {
  const [, month, day] = MONTH_AND_DAY.exec(String(birthday ?? '')) ?? []
  return Number(month) > 0 && Number(day) > 0 ? [month, day] : null
}

/**
 * The part of a stored birthday that may leave the server.
 * @param {string|null|undefined} birthday `YYYY-MM-DD`
 * @returns {string|null} `MM-DD`, or null when there is none.
 */
export const birthdayWithoutYear = (birthday) => monthAndDay(birthday)?.join('-') ?? null

/** Whether it is today where the reader is. */
export const isBirthdayToday = (birthday, now = new Date()) => {
  const [month, day] = monthAndDay(birthday) ?? []
  return Number(month) === now.getMonth() + 1 && Number(day) === now.getDate()
}

/** `May 4` in the reader's language, or null when there is none. */
export const formatBirthday = (birthday, locale) => {
  const [month, day] = monthAndDay(birthday) ?? []
  if (!month) return null
  // A leap year, or February 29 would read as March 1
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(Date.UTC(2000, month - 1, day))
}

/**
 * What a save does to the stored birthday. Empty leaves it alone: whoever saves can't be shown the
 * whole date, so an empty field says nothing about it, and removing it has to be said.
 * @param {FormData} formData
 * @returns {string|null|undefined} The new date, null to remove it, undefined to leave it.
 */
export const readBirthdayChange = (formData) => {
  const birthday = String(formData.get('birthday') ?? '').trim()
  if (birthday) return birthday
  return formData.get('removeBirthday') === '1' ? null : undefined
}
