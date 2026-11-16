/**
 * @file lib/stocks/fundamentals.js
 * @description A company's own numbers for the basket research, from SEC EDGAR: revenue and net
 * income with their growth, and its latest filings. Server-only. Free and keyless.
 *
 * EDGAR asks automated clients to name themselves and a contact in the User-Agent (no key, but a
 * request without one is refused), and to stay under ten requests a second. The contact is Hup's
 * public security address unless SEC_USER_AGENT names another; requests run a few at a time and
 * every answer is cached for twelve hours, since filings change at most a few times a quarter.
 *
 * Figures come from XBRL company facts: US filers report US GAAP (`us-gaap`), foreign ones on Form
 * 20-F often report IFRS (`ifrs-full`), sometimes in their home currency, which is named rather than
 * converted. Funds and companies EDGAR doesn't know (non-US listings) simply have no fundamentals:
 * the research says so instead of guessing.
 */

const USER_AGENT = process.env.SEC_USER_AGENT || 'Hup Social stock research security@hup.social'
const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'
const FACTS_URL = (cik) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`
const SUBMISSIONS_URL = (cik) => `https://data.sec.gov/submissions/CIK${cik}.json`
const CACHE_TTL_MS = 12 * 60 * 60_000
const FETCH_TIMEOUT_MS = 10_000
// A few at a time keeps a full shortlist (two requests a stock) well under EDGAR's 10 per second
const CONCURRENCY = 3

const REVENUE_CONCEPTS = [
  ['us-gaap', 'RevenueFromContractWithCustomerExcludingAssessedTax'],
  ['us-gaap', 'Revenues'],
  ['us-gaap', 'SalesRevenueNet'],
  ['us-gaap', 'RevenueFromContractWithCustomerIncludingAssessedTax'],
  ['ifrs-full', 'Revenue'],
]
const INCOME_CONCEPTS = [
  ['us-gaap', 'NetIncomeLoss'],
  ['us-gaap', 'ProfitLoss'],
  ['ifrs-full', 'ProfitLoss'],
]
const ANNUAL_FORMS = new Set(['10-K', '10-K/A', '20-F', '20-F/A', '40-F'])
const QUARTERLY_FORMS = new Set(['10-Q', '10-Q/A', '6-K'])
const RECENT_FORMS = new Set(['10-K', '10-Q', '20-F', '40-F', '8-K', '6-K'])

const cache = new Map()
let tickerMap = null

const getJson = async (url) => {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`EDGAR answered ${response.status}`)
  return response.json()
}

const cached = async (key, load) => {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value
  const value = await load()
  cache.set(key, { at: Date.now(), value })
  return value
}

/** Ticker -> zero-padded CIK, from EDGAR's own list (BRK.B is listed as BRK-B). */
const cikOf = async (ticker) => {
  if (!tickerMap || Date.now() - tickerMap.at > CACHE_TTL_MS) {
    const data = await getJson(TICKERS_URL)
    const map = new Map(Object.values(data).map((row) => [String(row.ticker).toUpperCase(), String(row.cik_str).padStart(10, '0')]))
    tickerMap = { at: Date.now(), map }
  }
  return tickerMap.map.get(String(ticker).toUpperCase().replace(/\./g, '-')) ?? null
}

const days = (start, end) => (new Date(end) - new Date(start)) / 86_400_000

/**
 * The series with the most recent figures among the concepts and units the company has used, so a
 * company that moved its revenue to another concept (NVIDIA did) or files newer years in its home
 * currency reads current, not years stale. USD wins a tie.
 */
const seriesOf = (facts, concepts) => {
  let best = null
  for (const [taxonomy, concept] of concepts) {
    const units = facts?.facts?.[taxonomy]?.[concept]?.units
    if (!units) continue
    for (const [unit, list] of Object.entries(units)) {
      const rows = (list ?? []).filter((row) => row.start && row.end && Number.isFinite(Number(row.val)))
      if (!rows.length) continue
      const latest = rows.reduce((max, row) => (String(row.end) > max ? String(row.end) : max), '')
      if (!best || latest > best.latest || (latest === best.latest && unit === 'USD' && best.unit !== 'USD')) best = { unit, rows, latest }
    }
  }
  return best ? { unit: best.unit, rows: best.rows } : null
}

/**
 * The change between two periods' values, worded for what it is: a growth rate only when both are
 * positive; a loss that narrowed, widened, or turned to profit is said as such, never as "+82%".
 */
const changeOf = (current, prior) => {
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior === 0) return {}
  if (current > 0 && prior > 0) return { growth: current / prior - 1 }
  if (current > 0 && prior < 0) return { trend: 'turned to a profit' }
  if (current < 0 && prior > 0) return { trend: 'turned to a loss' }
  return { trend: Math.abs(current) < Math.abs(prior) ? 'loss narrowed' : 'loss widened' }
}

/** One value per period, latest filing winning: the same period recurs in later filings' comparisons. */
const byPeriod = (rows) => {
  const periods = new Map()
  for (const row of rows) {
    const key = `${row.start}:${row.end}`
    const current = periods.get(key)
    if (!current || String(row.filed) > String(current.filed)) periods.set(key, row)
  }
  return [...periods.values()].sort((a, b) => String(b.end).localeCompare(String(a.end)))
}

/** Latest annual figure and the one before, and the latest quarter against the same quarter a year earlier. */
const growthOf = (series) => {
  if (!series) return null
  const annual = byPeriod(
    series.rows.filter((row) => ANNUAL_FORMS.has(row.form) && days(row.start, row.end) > 330 && days(row.start, row.end) < 400)
  )
  const quarterly = byPeriod(
    series.rows.filter(
      (row) =>
        (QUARTERLY_FORMS.has(row.form) || ANNUAL_FORMS.has(row.form)) && days(row.start, row.end) > 80 && days(row.start, row.end) < 100
    )
  )
  const result = { unit: series.unit }
  if (annual[0]) {
    result.annual = { value: Number(annual[0].val), end: annual[0].end, fy: annual[0].fy }
    const prior = annual.find((row) => Math.abs(days(row.end, annual[0].end) - 365) < 25)
    if (prior) Object.assign(result.annual, changeOf(Number(annual[0].val), Number(prior.val)))
  }
  if (quarterly[0]) {
    result.quarter = { value: Number(quarterly[0].val), end: quarterly[0].end }
    const yearAgo = quarterly.find((row) => Math.abs(days(row.end, quarterly[0].end) - 365) < 20)
    if (yearAgo) Object.assign(result.quarter, changeOf(Number(quarterly[0].val), Number(yearAgo.val)))
  }
  return result.annual || result.quarter ? result : null
}

/** The latest few periodic and current reports, newest first, with links to the documents. */
const recentFilings = (submissions, cik) => {
  const recent = submissions?.filings?.recent
  if (!recent?.form) return []
  const out = []
  for (let i = 0; i < recent.form.length && out.length < 3; i++) {
    if (!RECENT_FORMS.has(recent.form[i])) continue
    const accession = String(recent.accessionNumber[i]).replace(/-/g, '')
    out.push({
      form: recent.form[i],
      date: recent.filingDate[i],
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession}/${recent.primaryDocument[i]}`,
    })
  }
  return out
}

/**
 * Fundamentals for one company, or null when EDGAR has none (a fund, a non-US listing).
 * @returns {Promise<{cik: string, name: string, revenue: object|null, netIncome: object|null, filings: object[], factsUrl: string}|null>}
 */
export const fundamentalsFor = async (ticker) => {
  try {
    const cik = await cikOf(ticker)
    if (!cik) return null
    return await cached(cik, async () => {
      const [facts, submissions] = await Promise.all([
        getJson(FACTS_URL(cik)).catch(() => null),
        getJson(SUBMISSIONS_URL(cik)).catch(() => null),
      ])
      if (!facts && !submissions) return null
      return {
        cik,
        name: facts?.entityName || submissions?.name || ticker,
        revenue: growthOf(seriesOf(facts, REVENUE_CONCEPTS)),
        netIncome: growthOf(seriesOf(facts, INCOME_CONCEPTS)),
        filings: recentFilings(submissions, cik),
        factsUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-&dateb=&owner=include&count=40`,
      }
    })
  } catch (error) {
    console.error('[stocks] EDGAR read failed:', ticker, error?.message)
    return null
  }
}

/** Fundamentals for many tickers, a few at a time, keyed by ticker. Funds are skipped. */
export const fundamentalsForMany = async (stocks) => {
  const out = new Map()
  const queue = stocks.filter((stock) => !stock.isFund)
  const worker = async () => {
    while (queue.length) {
      const stock = queue.shift()
      out.set(stock.ticker, await fundamentalsFor(stock.ticker))
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return out
}
