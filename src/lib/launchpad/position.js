/**
 * @file lib/launchpad/position.js
 * @description One wallet's position in a coin and what it made, the way the ticket and the holders
 * table both state it. Coins are valued per chain at that chain's own price, since every chain is
 * its own market. Profit is what the coins are worth now plus what selling brought in, less what
 * buying cost: taken profit and the open position together. The cost basis is the trades Hup
 * recorded, so coins that arrived by transfer count toward the value with no cost behind them;
 * coins bridged through Hup carry their cost with them (chainPositions).
 */

const E18 = 10n ** 18n

/**
 * What coins held per chain are worth now, in wei.
 * @param {Record<string, bigint|string>} balances Coins per chain key, in base units.
 * @param {Record<string, {price?: bigint|null}>} markets Each chain's market, `price` in wei per whole coin.
 * @returns {bigint}
 */
export function positionValue(balances, markets) {
  return Object.entries(balances ?? {}).reduce((sum, [key, balance]) => sum + (BigInt(balance ?? 0) * BigInt(markets?.[key]?.price ?? 0)) / E18, 0n)
}

/**
 * Profit on a position, in wei, and as a share of what buying cost.
 * @param {bigint} value What the coins held are worth now.
 * @param {bigint} boughtWei ETH spent on buys.
 * @param {bigint} soldWei ETH brought in by sells.
 * @returns {{profit: bigint, roi: number|null}|null} null with no recorded trades to measure against;
 *   `roi` is null when nothing was bought here (coins that only came in by transfer).
 */
export function profitOf(value, boughtWei, soldWei) {
  if (boughtWei === 0n && soldWei === 0n) return null
  const profit = value + soldWei - boughtWei
  return { profit, roi: boughtWei > 0n ? Number((profit * 1_000_000n) / boughtWei) / 1_000_000 : null }
}

/**
 * ETH in and out for one wallet, from the coin's recorded trades on every chain, and the coins
 * its buys brought in.
 * @param {Array<{trader?: string, side: string, ethWei: string, tokenWei?: string}>} trades
 * @param {string} account
 * @returns {{bought: bigint, sold: bigint, coinsBought: bigint, coinsSold: bigint, count: number}}
 */
export function tradesOf(trades, account) {
  const me = account?.toLowerCase()
  const totals = { bought: 0n, sold: 0n, coinsBought: 0n, coinsSold: 0n, count: 0 }
  if (!me) return totals
  for (const trade of trades ?? []) {
    if (trade.trader?.toLowerCase() !== me) continue
    totals.count += 1
    if (trade.side === 'buy') {
      totals.bought += BigInt(trade.ethWei)
      totals.coinsBought += BigInt(trade.tokenWei ?? 0)
    } else {
      totals.sold += BigInt(trade.ethWei)
      totals.coinsSold += BigInt(trade.tokenWei ?? 0)
    }
  }
  return totals
}

/**
 * One wallet's position on every chain, with the cost of its coins following them across bridges.
 * Its recorded trades and the CCIP transfers Hup sent are replayed in time order at average cost:
 * a buy adds coins and their cost; a sell or a bridge out takes cost away at the chain's average;
 * a delivered transfer lands that cost on the destination chain, while one still in flight is
 * carried in `transit`. A failed transfer moved nothing. Coins that came in any other way (a plain
 * transfer, a bridge sent by someone else) arrive with no cost behind them.
 * @param {Array<{trader?: string, side: string, ethWei: string, tokenWei?: string, chainKey: string, at?: number}>} trades
 * @param {Array<{sender: string, receiver: string, sourceKey: string, destKey: string, amountWei: string, status: string, at?: number}>} transfers
 * @param {string} account
 * @returns {{chains: Record<string, {bought: bigint, sold: bigint, coinsBought: bigint, costIn: bigint, costOut: bigint, coinsIn: bigint, count: number}>, transit: Array<{chainKey: string, coins: bigint, cost: bigint}>, bought: bigint}}
 */
export function chainPositions(trades, transfers, account) {
  const me = account?.toLowerCase()
  const chains = {}
  const transit = []
  let bought = 0n
  if (!me) return { chains, transit, bought }
  // Coins and their cost per chain, as average-cost lots; the totals the ticket shows sit beside them
  const chain = (key) =>
    (chains[key] ??= { bought: 0n, sold: 0n, coinsBought: 0n, costIn: 0n, costOut: 0n, coinsIn: 0n, count: 0, coins: 0n, basis: 0n })
  // Takes coins off a chain at its average cost; coins beyond the tracked ones carry no cost
  const take = (row, coins) => {
    const taken = coins < row.coins ? coins : row.coins
    const cost = row.coins > 0n ? (row.basis * taken) / row.coins : 0n
    row.coins -= taken
    row.basis -= cost
    return cost
  }

  const events = [
    ...(trades ?? []).filter((trade) => trade.chainKey && trade.trader?.toLowerCase() === me).map((trade) => ({ kind: 'trade', at: Number(trade.at ?? 0), trade })),
    ...(transfers ?? [])
      .filter((transfer) => transfer.status !== 'failed' && transfer.sourceKey && transfer.destKey)
      .filter((transfer) => transfer.sender?.toLowerCase() === me || transfer.receiver?.toLowerCase() === me)
      .map((transfer) => ({ kind: 'bridge', at: Number(transfer.at ?? 0), transfer })),
  ].sort((a, b) => a.at - b.at)

  for (const event of events) {
    if (event.kind === 'trade') {
      const { trade } = event
      const row = chain(trade.chainKey)
      const eth = BigInt(trade.ethWei)
      const coins = BigInt(trade.tokenWei ?? 0)
      row.count += 1
      if (trade.side === 'buy') {
        row.bought += eth
        row.coinsBought += coins
        row.coins += coins
        row.basis += eth
        bought += eth
      } else {
        row.sold += eth
        take(row, coins)
      }
      continue
    }

    const { transfer } = event
    const coins = BigInt(transfer.amountWei)
    const sent = transfer.sender?.toLowerCase() === me
    const received = transfer.receiver?.toLowerCase() === me
    // Sent by someone else: the coins land like a plain transfer, with no cost of ours behind them
    if (!sent) continue
    const source = chain(transfer.sourceKey)
    const cost = take(source, coins)
    source.costOut += cost
    // Sent to someone else: the coins and their cost leave the wallet, as a gift would
    if (!received) continue
    if (transfer.status === 'delivered') {
      const dest = chain(transfer.destKey)
      dest.costIn += cost
      dest.coinsIn += coins
      dest.coins += coins
      dest.basis += cost
    } else {
      transit.push({ chainKey: transfer.destKey, coins, cost })
    }
  }

  for (const row of Object.values(chains)) {
    delete row.coins
    delete row.basis
  }
  return { chains, transit, bought }
}

/**
 * Profit on one chain from its chainPositions row: what the coins there are worth now, plus what
 * selling there brought in, less what buying there cost and what bridging in brought, plus the
 * cost bridged away. `roi` is against the cost put into the chain.
 * @param {bigint} value What the coins held on the chain are worth now.
 * @param {{bought: bigint, sold: bigint, costIn: bigint, costOut: bigint}|undefined} row
 * @returns {{profit: bigint, roi: number|null, cost: bigint}|null} null with nothing recorded there.
 */
export function chainProfit(value, row) {
  if (!row || (row.bought === 0n && row.sold === 0n && row.costIn === 0n && row.costOut === 0n)) return null
  const cost = row.bought + row.costIn
  const profit = value + row.sold + row.costOut - cost
  return { profit, cost, roi: cost > 0n ? Number((profit * 1_000_000n) / cost) / 1_000_000 : null }
}

/**
 * The market cap at a chain's average entry, in wei, counting coins bridged in at the cost they
 * carried. Null with no coins bought or bridged in there.
 * @param {{bought: bigint, coinsBought: bigint, costIn: bigint, coinsIn: bigint}|undefined} row
 * @param {bigint} totalSupply
 * @returns {bigint|null}
 */
export function chainEntryMarketCap(row, totalSupply) {
  if (!row) return null
  const coins = row.coinsBought + row.coinsIn
  return coins > 0n ? ((row.bought + row.costIn) * totalSupply) / coins : null
}

/**
 * The average prices a wallet bought and sold at, in wei per whole coin; null for a side it never
 * traded (or traded only before trades carried their coin amount).
 * @param {{bought: bigint, sold: bigint, coinsBought: bigint, coinsSold: bigint}} totals From tradesOf.
 * @returns {{entry: bigint|null, exit: bigint|null}}
 */
export function averagePrices({ bought, sold, coinsBought, coinsSold }) {
  return {
    entry: coinsBought > 0n ? (bought * E18) / coinsBought : null,
    exit: coinsSold > 0n ? (sold * E18) / coinsSold : null,
  }
}

/**
 * The market cap at a wallet's average entry, in wei: what the whole supply would be worth at the
 * average price its buys paid. Null without a recorded buy.
 * @param {{bought: bigint, coinsBought: bigint}} totals From tradesOf.
 * @param {bigint} totalSupply The coin's worldwide supply, in base units.
 * @returns {bigint|null}
 */
export function entryMarketCap({ bought, coinsBought }, totalSupply) {
  return coinsBought > 0n ? (bought * totalSupply) / coinsBought : null
}
