'use client'

/**
 * @file lib/launchpad/botBridge.js
 * @description The arbitrage bot's 'bridge' strategy. Instead of keeping a stock of every coin on
 * every chain, the bot buys a Hup coin with ETH where it is cheap, sends the coins over Chainlink
 * CCIP to its own address on the chain where it is dear (the same burn-and-mint path as the
 * launchpad's bridge card), waits for them to land and sells them there. Between trades it holds
 * nothing but ETH.
 *
 * A trade is a position that moves through stages and is saved after every step, so a closed or
 * reloaded tab picks it up where it stopped:
 *
 *   buy → bridge → flight → sell → done          (or 'unwound': sold back on the cheap chain)
 *
 * Every send saves its hash the moment the chain has it, so a resumed stage waits for that
 * transaction rather than sending another. Without a hash, balances decide: coins already on the
 * cheap chain mean the buy landed; coins gone from it mean they were bridged. Arrival is read
 * onchain from the bot's balance on the dear chain, with the transfers API (which asks the CCIP
 * explorer) only to notice a failed delivery.
 */

import { erc20Abi, parseEther } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { ccipRouterAbi } from '@/lib/launchpad/abis'
import { GAS_OVERHEAD, ensureSellAllowance, gasPaid, ladder, priceGap, readBotBalances, send, swap } from '@/lib/launchpad/botEngine'
import { fastTransferStatus, publicClient, quoteCcipFee, quoteSwap, readBridgeLimits } from '@/lib/launchpad/market'
import { minimumOut } from '@/lib/launchpad/protocol'

// Gas the CCIP leg costs on the cheap chain: the router approval and ccipSend with its pool burn
const APPROVE_GAS = 60_000n
const BRIDGE_GAS = 350_000n
const POLL_MS = 10_000
const DELIVERY_POLL_MS = 30_000
const STATUS_TTL_MS = 60_000
const STORE_KEY = 'hup:coins-bot-position'

export const STAGES = ['buy', 'bridge', 'flight', 'sell']
export const isOpen = (position) => Boolean(position) && STAGES.includes(position.stage)

const wait = (ms, shouldStop) =>
  new Promise((resolve) => {
    let waited = 0
    const tick = () => {
      if (waited >= ms || shouldStop?.()) return resolve()
      waited += 500
      setTimeout(tick, 500)
    }
    tick()
  })

// --- Storage: the open position, its bigints as "123n" strings ---

const replacer = (_key, value) => (typeof value === 'bigint' ? `${value}n` : value)
const reviver = (_key, value) => (typeof value === 'string' && /^-?\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value)

export function readPosition() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    return raw ? JSON.parse(raw, reviver) : null
  } catch {
    return null
  }
}

export function savePosition(position) {
  try {
    if (position) window.localStorage.setItem(STORE_KEY, JSON.stringify(position, replacer))
    else window.localStorage.removeItem(STORE_KEY)
  } catch {
    /* Storage blocked: the trade still runs, only without surviving a reload */
  }
}

// --- Lane checks, cached for a minute ---

const poolCache = new Map()
const statusCache = new Map()

/** The coin's CCIP token pool, the same address on every chain; asked of the launch API when the saved token predates it. */
async function ccipPoolOf(target) {
  if (target.ccipPool) return target.ccipPool
  const token = Object.values(target.chains)[0].token
  if (!poolCache.has(token)) {
    poolCache.set(
      token,
      fetch(`/api/v1/launchpad/${token}`)
        .then((response) => response.json())
        .then((body) => body?.data?.ccipPool ?? null)
        .catch(() => null),
    )
  }
  return poolCache.get(token)
}

/** Whether a fast move can go from one chain to the other for this coin right now. */
async function laneStatus(from, to, target, receiver) {
  const id = `${from}:${to}:${target.id}`
  const cached = statusCache.get(id)
  if (cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status
  const pool = await ccipPoolOf(target)
  const status = pool ? await fastTransferStatus(from, to, target.chains[from].token, pool, receiver) : { available: false, reason: 'pool' }
  statusCache.set(id, { at: Date.now(), status })
  return status
}

const LANE_REASONS = {
  chain: 'the source chain finalizes in seconds anyway',
  pool: 'this coin launched before fast moves',
  lane: 'Chainlink does not take fast moves on this lane yet',
}

// --- Scan ---

/**
 * The best bridge trade on one target right now, or why there is none. Net is ETH: what the sale on
 * the dear chain returns at its slippage floor, less the ETH spent, the CCIP fee, and the gas of the
 * buy, the approval, the bridge send and the sale. The sale is quoted now but happens minutes later,
 * so the net is a guess the price can still undo.
 */
export async function scanBridge({ target, address, settings }) {
  if (target.source !== 'coin') {
    return { id: target.id, symbol: target.symbol, source: target.source, skip: 'only Hup coins cross the CCIP bridge; the Hold stock strategy trades this token' }
  }
  const found = await priceGap(target, settings)
  if (found.skip) return found
  const { cheap, dear } = found
  const from = LAUNCH_CHAINS[cheap]
  const to = LAUNCH_CHAINS[dear]

  const lane = await laneStatus(cheap, dear, target, address)
  const fast = Boolean(lane.available)
  if (!fast && settings.bridgeSpeed !== 'any') {
    const why = lane.reason === 'error' ? `the fast quote failed (${lane.message})` : LANE_REASONS[lane.reason]
    return { ...found, skip: `no fast CCIP move from ${from.shortName}: ${why}. Allow finality moves in Settings to bridge anyway` }
  }

  const max = parseEther(String(settings.maxTradeEth))
  const reserve = parseEther(String(settings.reserveEth))
  const balances = settings.paper ? null : await readBotBalances(address, target)
  const spendable = settings.paper ? max : balances[cheap].eth - reserve
  if (spendable <= 0n) return { ...found, skip: `the bot wallet needs more than its ${settings.reserveEth} ETH gas reserve on ${from.name} to buy` }
  if (!settings.paper && balances[dear].eth <= 0n) return { ...found, skip: `the bot wallet needs ETH on ${to.name} for the sale's gas` }

  const side = target.chains[cheap]
  const exit = target.chains[dear]
  const [gasCheap, gasDear] = await Promise.all([publicClient(cheap).getGasPrice(), publicClient(dear).getGasPrice()])
  // What the coin's pool lets cross this route right now: a share of the supply set at launch, which
  // differs by factory, and drawn down by every holder's moves
  const pool = await ccipPoolOf(target)
  const limits = pool ? await readBridgeLimits(cheap, dear, pool).catch(() => null) : null
  const room = limits?.[fast ? 'fast' : 'normal']?.tokens ?? null
  const candidates = []
  let ccipFee = null
  for (const ethIn of ladder(max < spendable ? max : spendable, Number(settings.steps))) {
    try {
      const bought = await quoteSwap(cheap, side.token, true, ethIn, side.pool)
      if (room != null && bought.amountOut > room) continue
      // The fee hardly moves with the amount, so one quote serves every size
      ccipFee ??= (await quoteCcipFee(cheap, dear, side.token, address, bought.amountOut, { fast })).fee
      const sold = await quoteSwap(dear, exit.token, false, bought.amountOut, exit.pool)
      const gas = (bought.gasEstimate + GAS_OVERHEAD + APPROVE_GAS + BRIDGE_GAS) * gasCheap + (sold.gasEstimate + GAS_OVERHEAD) * gasDear
      const proceeds = minimumOut(sold.amountOut, settings.slippagePercent)
      candidates.push({ ethIn, buyOut: bought.amountOut, sellOut: sold.amountOut, gas, net: proceeds - ethIn - ccipFee - gas })
    } catch {
      /* A size the curve or the lane cannot take; the next one may */
    }
  }
  if (!candidates.length) return { ...found, skip: 'no size the pools and the CCIP lane can all take' }
  const cap = parseEther(String(settings.maxCcipFeeEth || '0.01'))
  if (ccipFee > cap) return { ...found, skip: `the CCIP fee is over the ${settings.maxCcipFeeEth} ETH cap` }

  const best = candidates.sort((x, y) => (y.net > x.net ? 1 : y.net < x.net ? -1 : 0))[0]
  const threshold = parseEther(String(settings.minProfitEth))
  return {
    ...found,
    ...best,
    target,
    mode: 'bridge',
    fast,
    ccipFee,
    minutes: from.transferMinutes[fast ? 'fast' : 'finality'],
    profitable: best.net > threshold,
    threshold,
  }
}

// --- Position ---

/** A new position from a scanned opportunity, not yet started. */
export function createPosition(opportunity) {
  const { target, symbol, cheap, dear, ethIn, buyOut, sellOut, net, fast, ccipFee, minutes } = opportunity
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    target,
    symbol,
    decimals: target.decimals ?? 18,
    cheap,
    dear,
    fast,
    minutes,
    ethIn,
    quotedBuyOut: buyOut,
    quotedSellOut: sellOut,
    quotedNet: net,
    quotedFee: ccipFee,
    stage: 'buy',
    amount: null,
    srcBefore: null,
    destBefore: null,
    sellEthBefore: null,
    ccipFee: 0n,
    gas: 0n,
    hashes: {},
    pending: null,
    openedAt: Date.now(),
    sentAt: null,
    landedAt: null,
    closedAt: null,
    ethOut: null,
    net: null,
    error: null,
  }
}

const tokenBalance = (key, token, owner, blockNumber) =>
  publicClient(key).readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner], ...(blockNumber ? { blockNumber } : {}) })

async function deliveryStatus(hash) {
  const response = await fetch(`/api/v1/launchpad/transfers?tx=${hash}`).catch(() => null)
  const body = response ? await response.json().catch(() => null) : null
  return body?.data?.[0]?.status ?? null
}

/**
 * Moves a position forward as far as it can go: through every stage to 'done', or until
 * `shouldStop` turns true while it waits (it never stops mid-send), or until a step fails. Each
 * step goes through `save`, so the caller can show it and keep it.
 * @returns {Promise<object>} The position as it stands.
 */
export async function advancePosition(privateKey, start, settings, { save, log = () => {}, shouldStop = () => false }) {
  let position = start
  const update = (patch) => {
    position = { ...position, ...patch }
    save(position)
    return position
  }
  const owner = privateKeyToAccount(privateKey).address
  const { target, cheap, dear, symbol } = position
  const from = LAUNCH_CHAINS[cheap]
  const to = LAUNCH_CHAINS[dear]
  const src = target.chains[cheap]
  const dst = target.chains[dear]
  const track = (stage) => ({ onHash: (hash) => update({ pending: { stage, hash } }) })
  const settle = (stage, receipt, extra = {}) =>
    update({ pending: null, hashes: { ...position.hashes, [stage]: receipt.transactionHash }, gas: position.gas + gasPaid(receipt), ...extra })

  /** A send that went out before a reload: its receipt, rather than a second send. */
  async function pendingReceipt(stage, key) {
    if (position.pending?.stage !== stage) return null
    const receipt = await publicClient(key).waitForTransactionReceipt({ hash: position.pending.hash })
    if (receipt.status !== 'success') {
      update({ pending: null, gas: position.gas + gasPaid(receipt) })
      return null
    }
    return receipt
  }

  if (position.stage === 'buy') {
    if (position.srcBefore == null) {
      const [srcBefore, destBefore] = await Promise.all([tokenBalance(cheap, src.token, owner), tokenBalance(dear, dst.token, owner)])
      update({ srcBefore, destBefore })
    }
    let receipt = await pendingReceipt('buy', cheap)
    if (!receipt) {
      const held = await tokenBalance(cheap, src.token, owner)
      if (held > position.srcBefore) {
        update({ stage: 'bridge', amount: held - position.srcBefore })
      } else {
        log('trade', `${symbol}: buying on ${from.shortName}…`)
        const quote = await quoteSwap(cheap, src.token, true, position.ethIn, src.pool)
        receipt = await swap(privateKey, cheap, target, true, position.ethIn, quote.amountOut, settings.slippagePercent, `Buy ${symbol} on ${from.name}`, track('buy'))
      }
    }
    if (receipt) {
      const held = await tokenBalance(cheap, src.token, owner, receipt.blockNumber)
      settle('buy', receipt, { stage: 'bridge', amount: held - position.srcBefore })
    }
    if (position.amount <= 0n) throw new Error(`${symbol}: the buy confirmed but no coins arrived on ${from.name}`)
  }

  if (position.stage === 'bridge') {
    let receipt = await pendingReceipt('bridge', cheap)
    if (!receipt) {
      const held = await tokenBalance(cheap, src.token, owner)
      if (held < position.srcBefore + position.amount) {
        // The coins left without a saved hash: the send went out before a reload; follow them by balance
        log('info', `${symbol}: the coins already left ${from.shortName}; following them to ${to.shortName}.`)
        update({ stage: 'flight', sentAt: position.sentAt ?? Date.now() })
      } else {
        const allowance = await publicClient(cheap).readContract({ address: src.token, abi: erc20Abi, functionName: 'allowance', args: [owner, from.router] })
        if (allowance < position.amount) {
          const approval = await send(privateKey, cheap, 'Allow CCIP', { address: src.token, abi: erc20Abi, functionName: 'approve', args: [from.router, position.amount] })
          update({ gas: position.gas + gasPaid(approval) })
        }
        const quoted = await quoteCcipFee(cheap, dear, src.token, owner, position.amount, { fast: position.fast })
        const cap = parseEther(String(settings.maxCcipFeeEth || '0.01'))
        if (quoted.fee > cap) throw new Error(`${symbol}: the CCIP fee rose over the ${settings.maxCcipFeeEth} ETH cap; the coins wait on ${from.name}`)
        // Kept before the send, so a reload after it still knows what the bridge cost
        update({ ccipFee: quoted.fee })
        log('trade', `${symbol}: sending over CCIP to ${to.shortName}${position.fast ? ' (fast)' : ''}…`)
        receipt = await send(
          privateKey,
          cheap,
          `Bridge ${symbol} to ${to.name}`,
          { address: from.router, abi: ccipRouterAbi, functionName: 'ccipSend', args: [to.selector, quoted.message], value: quoted.fee },
          track('bridge'),
        )
      }
    }
    if (receipt) {
      settle('bridge', receipt, { stage: 'flight', sentAt: Date.now(), ccipFee: position.ccipFee || position.quotedFee })
      // On Hup's record, so the bridge page and the coin's activity show it
      fetch('/api/v1/launchpad/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId: from.chain.id, txHash: receipt.transactionHash }),
      }).catch(() => {})
    }
  }

  if (position.stage === 'flight') {
    let lastDelivery = 0
    while (!shouldStop()) {
      const held = await tokenBalance(dear, dst.token, owner).catch(() => null)
      if (held != null && held >= position.destBefore + position.amount) {
        update({ stage: 'sell', landedAt: Date.now() })
        log('done', `${symbol}: landed on ${to.shortName} after ${minutesSince(position.sentAt)}.`)
        break
      }
      if (position.hashes.bridge && Date.now() - lastDelivery > DELIVERY_POLL_MS) {
        lastDelivery = Date.now()
        if ((await deliveryStatus(position.hashes.bridge)) === 'failed') {
          throw new Error(`${symbol}: CCIP reports the delivery to ${to.name} failed. It can be retried manually on the CCIP explorer.`)
        }
      }
      await wait(POLL_MS, shouldStop)
    }
    if (position.stage === 'flight') return position
  }

  if (position.stage === 'sell') {
    let receipt = await pendingReceipt('sell', dear)
    if (!receipt) {
      const held = await tokenBalance(dear, dst.token, owner)
      if (held < position.destBefore + position.amount) {
        // Sold before a reload without a saved hash: the ETH it made can no longer be told apart
        update({ stage: 'done', closedAt: Date.now(), note: 'Sold before a reload; the result is the quote, not a measurement.', net: position.quotedNet })
        return position
      }
      update({ gas: position.gas + (await ensureSellAllowance(privateKey, dear, dst.token, position.amount)) })
      const threshold = parseEther(String(settings.minProfitEth))
      const holdMs = Math.max(0, Number(settings.holdMinutes) || 0) * 60_000
      let quote
      let announced = false
      while (true) {
        quote = await quoteSwap(dear, dst.token, false, position.amount, dst.pool)
        const projected = minimumOut(quote.amountOut, settings.slippagePercent) - position.ethIn - position.ccipFee - position.gas
        if (projected >= threshold || Date.now() - position.landedAt >= holdMs) break
        if (!announced) {
          log('info', `${symbol}: the sale would net under the minimum now; waiting up to ${settings.holdMinutes} min for the price on ${to.shortName}.`)
          announced = true
        }
        if (shouldStop()) return position
        await wait(POLL_MS, shouldStop)
      }
      update({ sellEthBefore: await publicClient(dear).getBalance({ address: owner }) })
      log('trade', `${symbol}: selling on ${to.shortName}…`)
      receipt = await swap(privateKey, dear, target, false, position.amount, quote.amountOut, settings.slippagePercent, `Sell ${symbol} on ${to.name}`, track('sell'))
    }
    return close('sell', dear, receipt)
  }
  return position

  /** Closes on a confirmed sale: the ETH it brought in, and the trade's whole result. */
  async function close(stage, key, receipt) {
    const after = await publicClient(key).getBalance({ address: owner, blockNumber: receipt.blockNumber })
    const ethOut = position.sellEthBefore != null ? after - position.sellEthBefore + gasPaid(receipt) : null
    settle(stage, receipt, {})
    const net = ethOut != null ? ethOut - position.ethIn - position.ccipFee - position.gas : null
    return update({ stage: stage === 'sell' ? 'done' : 'unwound', ethOut, net, closedAt: Date.now() })
  }
}

/**
 * Gives up on the bridge and sells the coins back where they were bought: for a position stuck
 * before its coins left the cheap chain (a refused fee, a lane that stopped taking fast moves).
 */
export async function unwindPosition(privateKey, start, settings, { save, log = () => {} }) {
  if (start.stage !== 'bridge') throw new Error('Only coins still on the buying chain can be sold back')
  let position = start
  const update = (patch) => {
    position = { ...position, ...patch }
    save(position)
    return position
  }
  const owner = privateKeyToAccount(privateKey).address
  const { target, cheap, symbol } = position
  const src = target.chains[cheap]
  update({ gas: position.gas + (await ensureSellAllowance(privateKey, cheap, src.token, position.amount)) })
  const quote = await quoteSwap(cheap, src.token, false, position.amount, src.pool)
  const before = await publicClient(cheap).getBalance({ address: owner })
  log('trade', `${symbol}: selling back on ${LAUNCH_CHAINS[cheap].shortName}…`)
  const receipt = await swap(privateKey, cheap, target, false, position.amount, quote.amountOut, settings.slippagePercent, `Sell ${symbol} back on ${LAUNCH_CHAINS[cheap].name}`)
  const after = await publicClient(cheap).getBalance({ address: owner, blockNumber: receipt.blockNumber })
  const ethOut = after - before + gasPaid(receipt)
  const gas = position.gas + gasPaid(receipt)
  return update({ stage: 'unwound', ethOut, gas, net: ethOut - position.ethIn - position.ccipFee - gas, closedAt: Date.now(), hashes: { ...position.hashes, sell: receipt.transactionHash } })
}

const minuteFormat = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'minute', unitDisplay: 'short', maximumFractionDigits: 1 })
export const minutesSince = (at) => minuteFormat.format(Math.max(0, (Date.now() - (at ?? Date.now())) / 60_000))
