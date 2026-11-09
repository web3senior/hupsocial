export const chartViewKey = (view, seconds, metric) => `${view}:${seconds}:${metric}`
const storageKey = (token) => `hup:chart-views:${token.toLowerCase()}`

export function readChartViews(token) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(token)) || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) =>
      value && Number.isFinite(value.from) && Number.isFinite(value.to) && value.to > value.from,
    ).map(([key, value]) => {
      const range = value.range
      const validRange = range && Number.isFinite(range.from) && Number.isFinite(range.to) && range.to > range.from
      return [key, { from: value.from, to: value.to, ...(validRange ? { range, dataKey: value.dataKey } : {}) }]
    }))
  } catch {
    return {}
  }
}

export function writeChartViews(token, views) {
  try {
    window.localStorage.setItem(storageKey(token), JSON.stringify(views))
  } catch {
    // Pan/zoom still survives view switches in memory when storage is unavailable.
  }
}
