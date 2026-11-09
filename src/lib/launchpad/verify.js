/**
 * @file lib/launchpad/verify.js
 * @description Turns what a browser claims into what the chain says. Every API write goes through
 * here first: a launch is stored only when its params reproduce its address and the factory knows
 * it, a trade only as decoded from the receipt's PoolManager Swap log, a CCIP transfer only as the
 * router call the transaction actually made.
 */

import { decodeEventLog, decodeFunctionData, getAddress, isAddress, isHash, parseAbi, zeroAddress } from 'viem'
import { LAUNCH_CHAINS, launchChainById } from '@/config/launchpadChains'
import { ccipRouterAbi } from '@/lib/launchpad/abis'
import { messageIdFrom } from '@/lib/launchpad/delivery'
import { configuredFactory, publicClient, readLaunchRecord } from '@/lib/launchpad/market'
import { pairByAddress } from '@/config/launchpadStocks'
import { pairUsdPrices } from '@/lib/launchpad/pairPrices'
import { loadListedStocks } from '@/lib/launchpad/pairList'
import { tickerConflict } from '@/lib/launchpad/tickers'
import { launchPair, priceToWei, toWei } from '@/lib/launchpad/pairs'
import {
  buildParams,
  chainsOf,
  deserializeParams,
  localSupply,
  mainChainOf,
  pairOf,
  poolId,
  predictLaunch,
  priceFromSqrt,
  SUPPLY_SPLIT,
  tokenIsCurrency0,
  totalSupplyOf,
} from '@/lib/launchpad/protocol'

export class VerifyError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/**
 * Launch params as Hup lists them, rebuilt the way the composer builds them: split supply only (a
 * per-chain launch puts N x the supply in use), chains Hup knows, and each paired with a listed asset.
 */
function listedParams(rawParams) {
  try {
    let params = deserializeParams(rawParams)
    if (params.supplyMode !== SUPPLY_SPLIT) throw new Error('only split supply is listed on Hup')
    const chains = chainsOf(params)
    if (chains.length !== params.chainSelectors.length) throw new Error('it lists a chain Hup does not launch on')
    const shares = Object.fromEntries(
      chains.map((key) => [key, params.shareBps[params.chainSelectors.findIndex((s) => s === LAUNCH_CHAINS[key].selector)]]),
    )
    const pairs = Object.fromEntries(chains.map((key) => [key, pairOf(key, params)]))
    // Hup trades only the pairs it lists (config/launchpadStocks.js); the factory takes any ERC20
    for (const key of chains) {
      if (!pairByAddress(pairs[key].quote, key)) throw new Error(`${LAUNCH_CHAINS[key].name} pairs with an asset Hup does not list`)
    }
    params = buildParams({ name: params.name, symbol: params.symbol, chains, pairs, shares, launchBy: params.launchBy, nonce: BigInt(params.nonce) })
    return params
  } catch (error) {
    throw new VerifyError(`Launch params are invalid: ${error.message}`)
  }
}

/**
 * Checks a launch against the factory on every launch chain.
 * @returns {Promise<object>} The launch row and one row per chain, ready to upsert.
 */
export async function verifyLaunch({ token, creator, params: rawParams }) {
  // The listed stocks decide which pairs Hup accepts
  await loadListedStocks()
  const factory = configuredFactory()
  if (!factory) throw new VerifyError('Launching is not configured on this server', 503)
  if (!isAddress(token) || !isAddress(creator)) throw new VerifyError('Token and creator must be addresses')

  const params = listedParams(rawParams)

  const predicted = predictLaunch(factory, creator, params)
  if (predicted.token.toLowerCase() !== token.toLowerCase()) throw new VerifyError('These params do not produce this token address')
  // Hup lists one coin per ticker; a coin refused here still trades onchain, just not on Hup
  const conflict = await tickerConflict({ symbol: params.symbol, token: predicted.token })
  if (conflict) throw new VerifyError(conflict, 409)

  // One row per chain the coin lists; the factory's other chains are not this coin's
  const keys = chainsOf(params)
  const records = await Promise.all(keys.map((key) => readLaunchRecord(key, predicted.token, factory)))
  const chains = keys.map((key, i) => {
    const record = records[i]
    const launched = Boolean(record && record.creator.toLowerCase() === creator.toLowerCase())
    return {
      chainId: LAUNCH_CHAINS[key].chain.id,
      chainKey: key,
      shareBps: Number((localSupply(key, params) * 10_000n) / totalSupplyOf(params)),
      localSupply: localSupply(key, params).toString(),
      status: launched ? 'launched' : 'waiting',
      positionTokenId: launched ? record.positionTokenId.toString() : null,
      launchedAt: launched ? new Date(Number(record.createdAt) * 1000) : null,
    }
  })
  if (!chains.some((chain) => chain.status === 'launched')) throw new VerifyError('The factory has no record of this launch yet; try again once the transaction confirms', 409)

  const openingValueWei = await openingValueInWei(params)

  return {
    launch: {
      token: predicted.token,
      name: params.name,
      symbol: params.symbol,
      creator: getAddress(creator),
      factory,
      cell: predicted.cell,
      ccipPool: predicted.pool,
      params,
      openingValueWei: openingValueWei.toString(),
    },
    chains,
  }
}

/**
 * The whole supply's opening value in ETH: the reference the directory, chart and graduation
 * measure from. Read off an ETH-paired chain when there is one (the composer opens every chain at
 * the same ETH value); a coin paired with stocks everywhere converts its main chain's value.
 */
async function openingValueInWei(params) {
  const keys = [mainChainOf(params), ...chainsOf(params)]
  const ethKey = keys.find((key) => pairByAddress(pairOf(key, params).quote, key)?.kind === 'eth')
  if (ethKey) return pairOf(ethKey, params).openingValue

  const main = pairOf(keys[0], params)
  const wei = toWei(main.openingValue, pairByAddress(main.quote, keys[0]), await pairUsdPrices())
  if (wei == null) throw new VerifyError('Stock prices are unavailable right now; try again shortly', 503)
  return wei
}

const SWAP_EVENT = parseAbi([
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
])

const TRANSFER_EVENT = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)'])

/**
 * Swaps of `token`'s pool in one transaction, decoded from the receipt. `launch` is the stored
 * coin, whose params name this chain's pair. Amounts and prices are kept in ETH (a stock pair's
 * converted at today's prices) so every chain charts and compares alike; a stock trade also keeps
 * its amount in shares.
 */
export async function verifyTrades({ chainId, txHash, token }, launch) {
  await loadListedStocks()
  const network = launchChainById(chainId)
  if (!network) throw new VerifyError('Not a launch chain')
  if (!isHash(txHash) || !isAddress(token)) throw new VerifyError('Need a transaction hash and a token address')

  const pair = launchPair(launch, network.key)
  if (!pair) throw new VerifyError('This coin pairs with an asset Hup does not list on that chain')
  const usd = pair.kind === 'eth' ? null : await pairUsdPrices()
  const tokenFirst = tokenIsCurrency0(token, pair.address)

  const client = publicClient(network.key)
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null)
  if (!receipt) throw new VerifyError('Transaction not found or not yet confirmed', 409)
  if (receipt.status !== 'success') throw new VerifyError('Transaction reverted')

  const id = poolId(token, pair.address, launch.factory).toLowerCase()
  const block = await client.getBlock({ blockNumber: receipt.blockNumber })

  // The trader is whoever the coin moved for, read from the token's own Transfer in the receipt: the
  // PoolManager paying a buyer, or a seller paying the PoolManager. receipt.from is only who sent
  // the transaction, which is a relayer or bundler for smart and sponsored wallets. Coins from the v7
  // factory burned a launch tax on early buys (PoolManager → zero address), which is not the buyer.
  const poolManager = network.poolManager.toLowerCase()
  const factory = launch.factory.toLowerCase()
  const moved = { buy: null, sell: null }
  const transfers = []
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== token.toLowerCase()) continue
    try {
      const { args } = decodeEventLog({ abi: TRANSFER_EVENT, data: log.data, topics: log.topics })
      transfers.push(args)
      if (args.from.toLowerCase() === poolManager && args.to !== zeroAddress) moved.buy ??= { to: getAddress(args.to), value: args.value }
      else if (args.to.toLowerCase() === poolManager) moved.sell ??= getAddress(args.from)
    } catch {
      continue
    }
  }
  // The creator's opening buy runs inside launch: the coins pass through the factory on their way
  // to the creator, so the buyer is whoever the factory hands that same amount on to
  if (moved.buy?.to.toLowerCase() === factory) {
    const handedOn = transfers.find((args) => args.from.toLowerCase() === factory && args.value === moved.buy.value && args.to !== zeroAddress)
    if (handedOn) moved.buy.to = getAddress(handedOn.to)
  }
  moved.buy = moved.buy?.to ?? null

  const trades = []
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== network.poolManager.toLowerCase()) continue
    let event
    try {
      event = decodeEventLog({ abi: SWAP_EVENT, data: log.data, topics: log.topics })
    } catch {
      continue
    }
    if (event.args.id.toLowerCase() !== id) continue
    // Deltas are the swapper's: negative is paid in. The pair is currency0 unless the coin sorts first.
    const { amount0, amount1, sqrtPriceX96 } = event.args
    const [pairDelta, tokenDelta] = tokenFirst ? [amount1, amount0] : [amount0, amount1]
    const buy = pairDelta < 0n
    const pairAmount = pairDelta < 0n ? -pairDelta : pairDelta
    const ethWei = toWei(pairAmount, pair, usd)
    const priceWei = priceToWei(priceFromSqrt(sqrtPriceX96, tokenFirst, pair.decimals), pair, usd)
    if (ethWei == null || priceWei == null) throw new VerifyError(`The ${pair.symbol} price is unavailable right now; try again shortly`, 503)
    trades.push({
      token: getAddress(token),
      chainId: network.chain.id,
      txHash,
      logIndex: log.logIndex,
      trader: (buy ? moved.buy : moved.sell) ?? getAddress(receipt.from),
      side: buy ? 'buy' : 'sell',
      ethWei: ethWei.toString(),
      tokenWei: (tokenDelta < 0n ? -tokenDelta : tokenDelta).toString(),
      priceWei: priceWei.toString(),
      // In the pair's own base units, beside the ETH figure; null on an ETH pair, where they match
      quoteAmount: pair.kind === 'eth' ? null : pairAmount.toString(),
      blockNumber: receipt.blockNumber.toString(),
      tradedAt: new Date(Number(block.timestamp) * 1000),
    })
  }
  if (!trades.length) throw new VerifyError('No swap of this coin in that transaction')
  return trades
}

/** A ccipSend to the chain's router, as the transaction made it. */
export async function verifyTransfer({ chainId, txHash }) {
  const network = launchChainById(chainId)
  if (!network) throw new VerifyError('Not a launch chain')
  if (!isHash(txHash)) throw new VerifyError('Need a transaction hash')

  const client = publicClient(network.key)
  const [tx, receipt] = await Promise.all([client.getTransaction({ hash: txHash }).catch(() => null), client.getTransactionReceipt({ hash: txHash }).catch(() => null)])
  if (!tx || !receipt) throw new VerifyError('Transaction not found or not yet confirmed', 409)
  if (receipt.status !== 'success') throw new VerifyError('Transaction reverted')
  if (tx.to?.toLowerCase() !== network.router.toLowerCase()) throw new VerifyError('Not a CCIP router call')

  const { functionName, args } = decodeFunctionData({ abi: ccipRouterAbi, data: tx.input })
  if (functionName !== 'ccipSend') throw new VerifyError('Not a ccipSend')
  const [selector, message] = args
  const destination = Object.values(LAUNCH_CHAINS).find((item) => item.selector === selector)
  if (!destination || message.tokenAmounts.length !== 1) throw new VerifyError('Not a transfer between launch chains')

  return {
    token: getAddress(message.tokenAmounts[0].token),
    sourceChainId: network.chain.id,
    destChainId: destination.chain.id,
    sender: tx.from,
    receiver: getAddress(`0x${message.receiver.slice(-40)}`),
    amountWei: message.tokenAmounts[0].amount.toString(),
    feeWei: tx.value.toString(),
    txHash,
    messageId: messageIdFrom(receipt),
  }
}
