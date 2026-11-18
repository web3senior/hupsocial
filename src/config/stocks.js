/**
 * @file config/stocks.js
 * @description Stock Baskets: the tokenized-stock issuers Hup buys from, and the themes a
 * basket can be built around.
 *
 * Each issuer lives on one chain and trades against one stablecoin there, which a basket keeps as
 * its cash reserve: Coinbase's stocks on Base against USDC (their deep pools are Aerodrome USDC
 * pairs), Robinhood's on Robinhood Chain against USDG, Binance's bStocks on BNB Chain against USDT, Ondo's
 * on Ethereum against USDC.
 * Holding and trading them is permissionless; only minting and redeeming need the issuer's KYC.
 *
 * Themes are keyed by the underlying ticker (NVDA, not NVDAc), so one tag serves every issuer.
 * A ticker an issuer doesn't carry, or hasn't minted yet, is simply absent from that issuer's
 * universe — the basket builder reports it as unavailable rather than guessing a substitute.
 */

export const STOCK_ISSUERS = {
  coinbase: {
    key: 'coinbase',
    label: 'Coinbase',
    chainId: 8453,
    chainName: 'Base',
    apiBase: 'https://api.coinbase.com/v1/tokenized-stocks',
    cash: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', decimals: 6 },
    // Direct trading (contracts HupStockRouter): Aerodrome's CL factory here, WETH for two-hop
    // paths, and the router once deployed. Checked onchain 2026-11-16: USDC/stock pools exist.
    router: {
      factory: '0x9cb220581b91b0c83223012fe69688b92ad07a76',
      weth: '0x4200000000000000000000000000000000000006',
      // Deployed 2026-11-16 (checked onchain: factory, 25 bps, USDC as fee token); env overrides
      address: process.env.NEXT_PUBLIC_STOCK_ROUTER_8453 || '0xD30Ca19c025459E5163eE6F196AF301FF0F9f995',
    },
    kyberChain: 'base',
    // Coinbase tickers carry a trailing "c" (NVDAc): the underlying is the rest
    tickerOf: (symbol) => String(symbol || '').replace(/c$/, ''),
    restricted: 'Coinbase tokenized stocks are only available to persons in eligible jurisdictions outside the United States.',
  },
  robinhood: {
    key: 'robinhood',
    label: 'Robinhood',
    chainId: 4663,
    chainName: 'Robinhood Chain',
    apiBase: 'https://api.robinhood.com/rhj',
    cash: { address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', symbol: 'USDG', decimals: 6 },
    // Stock pools here mostly pair with WETH, so a path is often USDG -> WETH -> stock
    router: {
      factory: '0xc63d7338c178e805c544b8f897066bd3bbcbe136',
      weth: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
      // Deployed 2026-11-16 (checked onchain: factory, 25 bps, USDG as fee token); env overrides
      address: process.env.NEXT_PUBLIC_STOCK_ROUTER_4663 || '0x199cEC7B018b1e649fd4650E6B81Ae7cc2Ac62F2',
    },
    kyberChain: 'robinhood',
    tickerOf: (symbol) => String(symbol || ''),
    restricted:
      'Robinhood Stock Tokens may not be offered to U.S. persons, or in restricted jurisdictions including Canada, the United Kingdom and Switzerland.',
  },
  binance: {
    key: 'binance',
    label: 'Binance',
    chainId: 56,
    chainName: 'BNB Chain',
    // bStocks have no public list API: the curated BSTOCKS below, each checked onchain on load
    apiBase: null,
    // BSC's USDT has 18 decimals, unlike USDC and USDG
    cash: { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', decimals: 18 },
    // No HupStockRouter on BNB Chain: every trade routes through KyberSwap, charged the fallback fee
    router: null,
    kyberChain: 'bsc',
    // bStocks tickers carry a trailing "B" (NVDAB): the underlying is the rest
    tickerOf: (symbol) => String(symbol || '').replace(/B$/, ''),
    restricted: 'Binance bStocks are not offered to U.S. persons or in restricted jurisdictions; see the issuer prospectus for eligibility.',
  },
  ondo: {
    key: 'ondo',
    label: 'Ondo',
    chainId: 1,
    chainName: 'Ethereum',
    // Ondo has no keyless list API: the ONDO_STOCKS file below, each checked onchain on load
    apiBase: null,
    cash: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', decimals: 6 },
    // No HupStockRouter on Ethereum: liquidity is Uniswap v4 plus market makers that mint and redeem
    // with Ondo, which only aggregators reach, so every trade routes through KyberSwap
    router: null,
    kyberChain: 'ethereum',
    // Mainnet gas runs about a dollar or two a swap: a smaller leg would mostly pay for gas
    minLegUsd: 25,
    // Ondo tickers carry a trailing "on" (NVDAon): the underlying is the rest
    tickerOf: (symbol) => String(symbol || '').replace(/on$/, ''),
    restricted: 'Ondo tokenized stocks are not offered to U.S. persons or in restricted jurisdictions; see Ondo\'s terms for eligibility.',
  },
}

/**
 * Every genuine Ondo stock on Ethereum is a beacon proxy pointing here, which lookalikes aren't.
 * The list itself is config/ondoStocks.json (scripts/ondo-stocks.mjs rebuilds it), kept out of
 * this module so the browser bundles that import the issuers don't carry 450 rows;
 * lib/stocks/universe.js re-checks the beacon on every load and drops any token that fails.
 */
export const ONDO_BEACON = '0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598'

/**
 * Binance's bStocks on BNB Chain, from its launch list, each address checked onchain 2026-11-16:
 * all are the same 283-byte beacon proxy pointing at BSTOCKS_BEACON, which lookalikes don't.
 * lib/stocks/universe.js re-checks the beacon on every load and drops any token that fails.
 * `cmc` is the CoinMarketCap coin id, for a logo when Coinbase has none for the ticker.
 */
export const BSTOCKS_BEACON = '0x156d6dce9a4f6139a3406f1f021f1a4880de93a3'

export const BSTOCKS = [
  { symbol: 'AMDB', name: 'Advanced Micro Devices', address: '0x75fd4cf6f8392e41e70391d60c90c0d5211603a1', cmc: 40214 },
  { symbol: 'CRCLB', name: 'Circle Internet Group', address: '0x80f3d493ebce97e343c53d29a137942416b4ffc0', cmc: 40213 },
  { symbol: 'EWYB', name: 'iShares MSCI South Korea ETF', address: '0xbe82f76637dba2c114c41df856c2c51e522e2cb8', cmc: 40538 },
  { symbol: 'INTCB', name: 'Intel', address: '0xe614e2fc6c787035ff51f452e8e826bfd32d5283', cmc: 40539 },
  { symbol: 'LITEB', name: 'Lumentum Holdings', address: '0x64748bea17b6d19e242adf20425de2440c656142', cmc: 40591 },
  { symbol: 'METAB', name: 'Meta Platforms', address: '0x7425889fe94f9d693e8daefe88bcced6acfef4c0', cmc: 40592 },
  { symbol: 'MSFTB', name: 'Microsoft', address: '0x80106cb3ead06659a5ad19df39d9b4733863b9b0', cmc: 40589 },
  { symbol: 'MSTRB', name: 'Strategy', address: '0xe87afb3076aeb0f9b14e368de8145ae6a2826a14', cmc: 40536 },
  { symbol: 'MUB', name: 'Micron Technology', address: '0xcdf2f3e0fa43c47a6662a91c9e4a7c5f69762699', cmc: 40212 },
  { symbol: 'NVDAB', name: 'NVIDIA', address: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436', cmc: 40215 },
  { symbol: 'PLTRB', name: 'Palantir Technologies', address: '0x0ca5d51d0277bd006fd9607d3e560785ebad8222', cmc: 40590 },
  { symbol: 'QQQB', name: 'Invesco QQQ', address: '0x205812cdbed920aff76c6580abd681a46d11efc7', cmc: 40593 },
  { symbol: 'SNDKB', name: 'Sandisk', address: '0x3ee4df61bd4f867e349beae8bfe07bc31b4850fb', cmc: 40216 },
  { symbol: 'SPCXB', name: 'SpaceX', address: '0xbe9d156892e55e7154bcd3cb0fea677f9d3103e1', cmc: 40217 },
  { symbol: 'TSLAB', name: 'Tesla', address: '0x5b1910eaad6450e50f816082aa078c41f10c292f', cmc: 40540 },
]

export const ISSUER_KEYS = Object.keys(STOCK_ISSUERS)

export const issuerFor = (key) => STOCK_ISSUERS[key] ?? null

export const issuerByChain = (chainId) => Object.values(STOCK_ISSUERS).find((issuer) => issuer.chainId === Number(chainId)) ?? null

/** The smallest trade worth making on an issuer's chain: its own floor where gas is dear, else the shared one. */
export const minLegUsdOf = (key) => STOCK_ISSUERS[key]?.minLegUsd ?? BASKET_LIMITS.minLegUsd

// Limits a brief may set. Code enforces them after the model answers, never the model alone.
export const BASKET_LIMITS = {
  minHoldings: 2,
  // Eight: the allocation bar's validated categorical palette has eight hues, never cycled
  maxHoldings: 8,
  // Per-company cap, in basis points
  minCapBps: 1000,
  maxCapBps: 6000,
  defaultCapBps: 3000,
  // Cash reserve kept in the issuer's stablecoin
  maxCashBps: 5000,
  defaultCashBps: 1000,
  // Drift that triggers a rebalance proposal, measured on any one holding's weight
  minBandBps: 200,
  maxBandBps: 2000,
  defaultBandBps: 500,
  // A leg smaller than this is not worth its gas and slippage
  minLegUsd: 2,
  maxBriefChars: 600,
}

export const REBALANCE_CADENCES = ['daily', 'weekly', 'monthly']

/**
 * Hup's fee on stock trades lives onchain, in each chain's HupStockRouter: its owner sets the rate
 * and the recipient from /admin (Stocks), and the app reads them from there (lib/stocks/fees.js) —
 * the direct route pays it onchain, the KyberSwap route is charged the same rate to the same wallet.
 * These are only the fallback for when a router can't be read: what both were deployed with.
 */
export const STOCK_TRADE_FEE = {
  bps: 25,
  recipient: '0x20e229667Cec8A0e9D3C6Fb89693B2a44ec2C50e',
  active: true,
}

/**
 * Themes, each a list of underlying tickers. A ticker may sit in several themes. Order is the
 * order the brief form shows them in.
 */
export const STOCK_THEMES = [
  {
    id: 'ai-chips',
    label: 'AI & chips',
    tickers: ['NVDA', 'AMD', 'AVGO', 'TSM', 'MU', 'ARM', 'MRVL', 'SKHY', 'SNDK', 'WDC', 'INTC', 'QCOM', 'ASML', 'AMAT', 'LRCX', 'KLAC', 'ALAB', 'CRDO', 'SMCI', 'CBRS', 'SMH', 'SOXX'],
  },
  {
    id: 'ai-software',
    label: 'AI software & cloud',
    tickers: ['MSFT', 'GOOGL', 'META', 'ORCL', 'PLTR', 'CRWV', 'NBIS', 'SNOW', 'NOW', 'DDOG', 'MDB', 'AI', 'SOUN', 'TEM', 'PATH', 'APP'],
  },
  { id: 'big-tech', label: 'Big Tech', tickers: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA', 'TSLA', 'NFLX', 'QQQ', 'XLK'] },
  { id: 'space', label: 'Space', tickers: ['SPCX', 'RKLB', 'ASTS', 'LUNR', 'RDW', 'FLY', 'PL', 'KRMN', 'VOYG', 'SPCE', 'BKSY', 'SIDU', 'GSAT'] },
  { id: 'crypto', label: 'Crypto economy', tickers: ['COIN', 'MSTR', 'HOOD', 'CRCL', 'GLXY', 'BMNR', 'MARA', 'RIOT', 'CLSK', 'IREN', 'CIFR', 'WULF', 'HUT', 'CORZ', 'SBET', 'XXI', 'GEMI', 'BULL'] },
  { id: 'quantum', label: 'Quantum', tickers: ['IONQ', 'RGTI', 'QBTS', 'QUBT', 'INFQ', 'QNT'] },
  { id: 'robotics', label: 'Robotics & autonomy', tickers: ['TSLA', 'SERV', 'RR', 'SYM', 'AUR', 'ISRG', 'ROK', 'TER', 'CGNX', 'ZBRA', 'JOBY', 'ACHR', 'WRD', 'HSAI', 'OUST', 'MVIS'] },
  { id: 'energy-ai', label: 'Power for AI', tickers: ['CEG', 'VST', 'OKLO', 'SMR', 'NNE', 'LEU', 'BE', 'VRT', 'GEV', 'PWR', 'FLNC', 'APLD', 'POWL'] },
  { id: 'clean-energy', label: 'Clean energy', tickers: ['FSLR', 'ENPH', 'RUN', 'PLUG', 'FLNC', 'BE', 'QS', 'SLDP', 'ENVX', 'CHPT', 'BLNK'] },
  { id: 'ev', label: 'Electric vehicles', tickers: ['TSLA', 'RIVN', 'LCID', 'NIO', 'LI', 'F'] },
  { id: 'cybersecurity', label: 'Cybersecurity', tickers: ['CRWD', 'PANW', 'ZS', 'FTNT', 'OKTA', 'S', 'NET', 'RBRK'] },
  { id: 'health', label: 'Health & biotech', tickers: ['LLY', 'NVO', 'UNH', 'JNJ', 'MRK', 'PFE', 'ABT', 'AMGN', 'GILD', 'VRTX', 'REGN', 'MRNA', 'HIMS', 'ISRG', 'TEM', 'RXRX', 'BEAM', 'NTLA', 'VKTX'] },
  { id: 'fintech', label: 'Fintech', tickers: ['HOOD', 'SOFI', 'PYPL', 'XYZ', 'AFRM', 'UPST', 'NU', 'V', 'AXP', 'COIN', 'FUTU'] },
  { id: 'consumer', label: 'Brands people love', tickers: ['AAPL', 'NKE', 'SBUX', 'MCD', 'KO', 'PEP', 'COST', 'WMT', 'LULU', 'CMG', 'CELH', 'DIS', 'ELF', 'CAVA'] },
  { id: 'gaming', label: 'Gaming & media', tickers: ['RBLX', 'TTWO', 'GME', 'U', 'NFLX', 'DIS', 'SONY', 'SPOT', 'RDDT', 'AMC'] },
  { id: 'defense', label: 'Defense & security', tickers: ['LMT', 'RTX', 'LHX', 'HII', 'KTOS', 'AVAV', 'AXON', 'RCAT', 'PLTR', 'BA'] },
  { id: 'banks', label: 'Banks & finance', tickers: ['JPM', 'BAC', 'GS', 'BX', 'OWL', 'BRK.B', 'V', 'AXP'] },
  { id: 'index', label: 'Broad market ETFs', tickers: ['SPY', 'QQQ', 'VTI', 'SCHD', 'BND', 'SGOV', 'SHY', 'GLD', 'SLV', 'GDX', 'INDA', 'EWY', 'EWT', 'SPMO'] },
]

export const THEME_IDS = STOCK_THEMES.map((theme) => theme.id)

export const themeFor = (id) => STOCK_THEMES.find((theme) => theme.id === id) ?? null

/** Themes a ticker belongs to, as ids. */
export const themesOfTicker = (ticker) => STOCK_THEMES.filter((theme) => theme.tickers.includes(ticker)).map((theme) => theme.id)

// Tickers that are funds rather than companies: the per-company cap doesn't read the same for them,
// and the research prompt should not call them companies
export const ETF_TICKERS = new Set(['SPY', 'QQQ', 'VTI', 'SCHD', 'BND', 'SGOV', 'SHY', 'GLD', 'SLV', 'GDX', 'INDA', 'EWY', 'EWT', 'SPMO', 'SMH', 'SOXX', 'XLK', 'USO'])
