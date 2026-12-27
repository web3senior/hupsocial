/**
 * @file lib/insights/periods.js
 * @description The periods the Insights page can look back over, shared by the menu and the API
 * so neither offers one the other does not know.
 */
import { FREE_INSIGHTS_DAYS } from '@/lib/premium'

/* `step` is how many days one bar covers. A year is 52 whole weeks rather than 365 days, so its
   first bar is a full week like the others and the bars still add up to the total. */
export const INSIGHTS_PERIODS = [
  { value: '7d', name: '7 days', days: 7, step: 1 },
  { value: '14d', name: '14 days', days: 14, step: 1 },
  { value: '30d', name: '30 days', days: 30, step: 1 },
  { value: '90d', name: '90 days', days: 90, step: 1 },
  { value: '365d', name: '12 months', days: 364, step: 7 },
]

export const DEFAULT_INSIGHTS_PERIOD = '30d'

export const isPremiumPeriod = (period) => period.days > FREE_INSIGHTS_DAYS

/**
 * @param {string|null} value A period's name, as the page asks for it.
 * @returns {Object} That period, or the default one for a name that does not exist.
 */
export const findInsightsPeriod = (value) =>
  INSIGHTS_PERIODS.find((period) => period.value === value) ?? INSIGHTS_PERIODS.find((period) => period.value === DEFAULT_INSIGHTS_PERIOD)

/** What to call a period of so many days in a sentence: "30 days", but "12 months" and not 364 days. */
export const periodName = (days) => INSIGHTS_PERIODS.find((period) => period.days === days)?.name ?? `${days} days`
