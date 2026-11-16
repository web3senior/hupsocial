/**
 * @file lib/stocks/tickers.js
 * @description Whether a cashtag is a tradable tokenized stock, for the browser. The directory is
 * fetched once per page load, on the first tap of a cashtag the crypto registry doesn't know,
 * and kept: its tickers change when an issuer lists a stock, not between taps.
 */

let tickers = null

const loadTickers = () => {
  if (!tickers) {
    tickers = fetch('/api/v1/stocks/market')
      .then((response) => response.json())
      .then((json) => new Set((json?.data?.stocks ?? []).map((row) => row.ticker)))
      .catch(() => {
        // A failed load must not stick: the next tap tries again
        tickers = null
        return new Set()
      })
  }
  return tickers
}

/** @returns {Promise<boolean>} */
export const isTradableStock = async (symbol) => (await loadTickers()).has(String(symbol ?? '').toUpperCase())
