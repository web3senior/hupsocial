/* How the Insights page writes numbers and dates, in the reader's own language. Days arrive as
   'YYYY-MM-DD', already in the reader's time zone, so they are only ever read back as UTC. */

const wholeNumber = new Intl.NumberFormat()
const shortNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const wholePercent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 })
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const datedDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const ownShortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const ownDatedDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const hourOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' })

const dateOf = (day) => new Date(`${day}T00:00:00Z`)

export const formatNumber = (value) => wholeNumber.format(value)
export const formatShort = (value) => shortNumber.format(value)
export const formatPercent = (value) => wholePercent.format(value)

/** An average: one decimal while it is small enough for that to say something. */
export const formatAverage = (value) => (value < 100 ? oneDecimal.format(value) : shortNumber.format(value))

/** "Sep 9" */
export const formatDay = (day) => shortDay.format(dateOf(day))
/** "Sep 9, 2026" */
export const formatDatedDay = (day) => datedDay.format(dateOf(day))
/** "Sep 3 – 9" */
export const formatSpan = (start, end) => shortDay.formatRange(dateOf(start), dateOf(end))
/** What one bar of the chart covers: "Wed, Sep 9", or "Sep 3 – 9" for a week. */
export const formatBucket = ({ start, end }) => (start === end ? fullDay.format(dateOf(start)) : formatSpan(start, end))

/** The day a post went out where the reader is: "Sep 9", with its year once that is not this one. */
export const formatPostDate = (seconds) => {
  const date = new Date(seconds * 1000)
  return (date.getFullYear() === new Date().getFullYear() ? ownShortDay : ownDatedDay).format(date)
}

/** "10 PM", for an hour from 0 to 24. */
export const formatHour = (hour) => hourOfDay.format(Date.UTC(2023, 0, 1, hour))

/** A weekday's name, where 0 is Sunday. 1 January 2023 was one. */
export const formatWeekday = (weekday, width) => new Intl.DateTimeFormat(undefined, { weekday: width, timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + weekday))

/** "1 like", "42 likes" */
export const countOf = (metric, value) => `${formatNumber(value)} ${value === 1 ? metric.one : metric.many}`
