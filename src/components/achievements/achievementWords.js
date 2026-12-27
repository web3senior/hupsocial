// How achievements are put into words, shared by /achievements and the details dialog.

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const plain = new Intl.NumberFormat('en-US')
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const utcDay = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

/** "8 holders" */
export const holdersText = (count) => (count ? `${compact.format(count)} ${count === 1 ? 'holder' : 'holders'}` : 'No holders yet')

/** "8 · <0.1% of members", for a line already headed Holders. */
export function holdersShareText(count, total) {
  if (!count) return 'Nobody yet'
  if (!(total > 0)) return compact.format(count)
  const share = count / total
  return `${compact.format(count)} · ${share < 0.001 ? '<0.1%' : percent.format(share)} of members`
}

/** When it was earned: "Nov 5, 2026". */
export const awardText = ({ awardedAt }) => (awardedAt ? day.format(new Date(awardedAt)) : '')

/** "3 of 5 people". The unit is lib/achievementProgress.js's own word for what it counted. */
export const stepText = ({ unit, value, target }) => `${plain.format(value)} of ${plain.format(target)} ${unit}`

/** How close a wallet is, 0 to 1. Every step weighs the same: done with one of two is half way. */
export const progressShare = (steps) =>
  steps?.length ? steps.reduce((sum, { value, target }) => sum + (target > 0 ? value / target : 0), 0) / steps.length : 0

const closingTime = (item) => (item.closesAt ? Date.parse(`${item.closesAt.replace(' ', 'T')}Z`) : Infinity)

/** Whether an achievement can no longer be earned. */
export const isClosed = (item) => closingTime(item) <= Date.now()
export const closedText = (item) => `Closed ${utcDay.format(closingTime(item))}`
