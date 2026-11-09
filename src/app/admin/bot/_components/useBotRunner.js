'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from '@/components/NextToast'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { advancePosition, createPosition, isOpen, readPosition, savePosition, scanBridge, unwindPosition } from '@/lib/launchpad/botBridge'
import { ethText, executeOpportunity, scanTarget, sellAllTarget, toTarget } from '@/lib/launchpad/botEngine'
import { formatAmount, formatUsd, shortAddress } from '@/lib/launchpad/format'

const LOG_LIMIT = 300

// Which numbers in the settings form are typed as text but read as numbers
const numeric = (settings) => ({ ...settings, minGapBps: Number(settings.minGapBps), steps: Number(settings.steps) })

const signed = (wei) => `${wei < 0n ? '−' : '+'}${ethText(wei)}`

/**
 * The bot's loop and everything it knows while it runs: the log, the session's totals, the last
 * scan of every token and the trade in progress. A bridge trade outlives the tab (it is saved after
 * every step), so a reload finds it here again and can resume, sell back or forget it.
 */
export default function useBotRunner({ vault, keyRef, unlocked, settings, tokens, targets, usd, onTraded }) {
  const [running, setRunning] = useState(false)
  // What the loop is doing right now: idle, scanning, waiting, trading, or a position's stage
  const [phase, setPhase] = useState('idle')
  const [nextScanAt, setNextScanAt] = useState(null)
  const [busy, setBusy] = useState(null)
  const [log, setLog] = useState([])
  const [totals, setTotals] = useState({ trades: 0, spent: 0n, net: 0n })
  const [scans, setScans] = useState({})
  const [position, setPosition] = useState(readPosition)
  const [lastTrade, setLastTrade] = useState(null)
  const [halt, setHalt] = useState(null)

  const stopRef = useRef(false)
  const loopRef = useRef(null)
  const positionRef = useRef(position)
  const latest = useRef({ settings, targets, usd })
  useEffect(() => {
    latest.current = { settings, targets, usd }
  }, [settings, targets, usd])
  useEffect(
    () => () => {
      stopRef.current = true
    },
    [],
  )

  const write = useCallback((kind, text) => setLog((current) => [{ at: Date.now(), kind, text }, ...current].slice(0, LOG_LIMIT)), [])

  const keep = useCallback((next) => {
    positionRef.current = next
    setPosition(next)
    savePosition(isOpen(next) ? next : null)
  }, [])

  const usdText = (wei) => {
    const price = latest.current.usd
    if (!price || wei == null) return ''
    return ` (${wei < 0n ? '−' : '+'}${formatUsd((Number(wei < 0n ? -wei : wei) / 1e18) * price)})`
  }

  const stop = useCallback(
    (reason, kind = 'stop') => {
      stopRef.current = true
      setRunning(false)
      setPhase('idle')
      setNextScanAt(null)
      if (reason) write(kind, reason)
    },
    [write],
  )

  /** A closed bridge trade: on the record, off the open slot. */
  const closeTrade = (closed) => {
    setLastTrade(closed)
    keep(null)
    const net = closed.net ?? 0n
    setTotals((current) => ({ ...current, trades: current.trades + 1, net: current.net + net }))
    const what = closed.stage === 'unwound' ? `sold back on ${LAUNCH_CHAINS[closed.cheap].shortName}` : 'closed'
    write(net >= 0n ? 'done' : 'stop', `${closed.symbol}: ${what}, ${signed(net)}${usdText(net)}${closed.note ? `. ${closed.note}` : ''}`)
    onTraded()
    return net
  }

  /** Carries the open trade as far as it goes. Throws on a failed step, after saving why on the trade. */
  const carry = async (resumed) => {
    const live = numeric(latest.current.settings)
    // A fresh attempt: the last failure no longer stands
    const current = resumed.error ? { ...resumed, error: null } : resumed
    if (current !== resumed) keep(current)
    try {
      const next = await advancePosition(keyRef.current, current, live, {
        save: (step) => {
          keep(step)
          setPhase(step.stage)
        },
        log: write,
        shouldStop: () => stopRef.current,
      })
      if (!isOpen(next)) return closeTrade(next)
      return null
    } catch (error) {
      const reason = error.shortMessage || error.message
      keep({ ...positionRef.current, error: reason })
      throw new Error(reason)
    }
  }

  const run = async () => {
    const start = latest.current.settings
    if (!start.paper && !unlocked) return toast('Unlock the wallet first', 'error')
    if (isOpen(positionRef.current) && (start.paper || !unlocked)) return toast('A live trade is open: unlock the wallet and run live to finish it, or forget it', 'error')
    stopRef.current = false
    setHalt(null)
    setRunning(true)
    write('info', `${start.paper ? 'Started in paper mode: nothing will be sent' : 'Started live'} · ${start.strategy === 'bridge' ? 'bridge strategy' : 'hold-stock strategy'}.`)
    let spent = 0n
    let net = 0n

    while (!stopRef.current) {
      const settingsNow = numeric(latest.current.settings)
      const daily = Number(settingsNow.dailyEth)
      const maxLoss = Number(settingsNow.maxLossEth)

      // One trade at a time: an open bridge trade comes before any new scan
      if (isOpen(positionRef.current)) {
        try {
          const closed = await carry(positionRef.current)
          if (closed != null) net += closed
        } catch (error) {
          setHalt(error.message)
          stop(error.message)
          break
        }
        if (Number(net) / 1e18 < -maxLoss) {
          stop(`Loss limit of ${maxLoss} ETH reached.`)
          break
        }
        continue
      }

      setPhase('scanning')
      const bridge = settingsNow.strategy === 'bridge'
      const found = []
      for (const target of latest.current.targets) {
        if (stopRef.current) break
        try {
          const scan = bridge ? scanBridge : scanTarget
          const result = await scan({ target, address: vault.address, settings: settingsNow })
          setScans((current) => ({ ...current, [target.id]: { ...result, target: undefined, at: Date.now() } }))
          if (result.skip) write('skip', `${target.symbol}: ${result.skip}`)
          else if (!result.profitable) write('skip', `${target.symbol}: best net ${signed(result.net)}${usdText(result.net)} is under the minimum`)
          else found.push(result)
        } catch (error) {
          const reason = error.shortMessage || error.message
          setScans((current) => ({ ...current, [target.id]: { id: target.id, symbol: target.symbol, skip: `could not read (${reason})`, at: Date.now() } }))
          write('skip', `${target.symbol}: could not read (${reason})`)
        }
      }
      if (!latest.current.targets.length) write('info', 'No token to trade on the chosen chains.')

      const best = found.sort((x, y) => (y.net > x.net ? 1 : -1))[0]
      if (best && !stopRef.current) {
        const route = `${LAUNCH_CHAINS[best.cheap].shortName} → ${LAUNCH_CHAINS[best.dear].shortName}`
        const label = bridge
          ? `${best.symbol}: buy ${ethText(best.ethIn)} on ${route} via CCIP${best.fast ? ' fast' : ''} (~${best.minutes} min, fee ${ethText(best.ccipFee)}), about ${signed(best.net)}${usdText(best.net)}`
          : `${best.symbol}: buy on ${LAUNCH_CHAINS[best.cheap].shortName} for ${ethText(best.ethIn)}, sell on ${LAUNCH_CHAINS[best.dear].shortName}, about ${signed(best.net)}${usdText(best.net)}`

        if (settingsNow.paper) {
          write('paper', `Would trade ${label}`)
          spent += best.ethIn
          net += best.net
          setTotals((current) => ({ trades: current.trades + 1, spent: current.spent + best.ethIn, net: current.net + best.net }))
        } else if (Number(spent + best.ethIn) / 1e18 > daily) {
          stop(`Daily limit of ${daily} ETH reached.`)
          break
        } else if (bridge) {
          write('trade', `Opening ${label}`)
          spent += best.ethIn
          setTotals((current) => ({ ...current, spent: current.spent + best.ethIn }))
          keep(createPosition(best))
          // Straight on to the trade, no wait
          continue
        } else {
          setPhase('trading')
          write('trade', `Trading ${label}…`)
          try {
            const hashes = await executeOpportunity(keyRef.current, best, settingsNow)
            spent += best.ethIn
            net += best.net
            setTotals((current) => ({ trades: current.trades + 1, spent: current.spent + best.ethIn, net: current.net + best.net }))
            write('done', `${best.symbol}: done (buy ${shortAddress(hashes.buy)}, sell ${shortAddress(hashes.sell)})`)
            onTraded()
          } catch (error) {
            // A failed leg or an unclear send stops everything: never trade on top of an unknown
            setHalt(error.message)
            stop(error.message)
            break
          }
        }
        if (Number(net) / 1e18 < -maxLoss) {
          stop(`Loss limit of ${maxLoss} ETH reached.`)
          break
        }
      }

      const pause = Math.max(5, Number(settingsNow.intervalS) || 30) * 1000
      setPhase('waiting')
      setNextScanAt(Date.now() + pause)
      for (let waited = 0; waited < pause && !stopRef.current; waited += 500) await new Promise((resolve) => setTimeout(resolve, 500))
      setNextScanAt(null)
    }
    setRunning(false)
    setPhase('idle')
  }

  const start = () => {
    loopRef.current = run()
  }

  /** Finishes the open trade alone, without scanning for another. */
  const resume = async () => {
    if (!unlocked) return toast('Unlock the wallet first', 'error')
    if (!isOpen(positionRef.current)) return
    stopRef.current = false
    setHalt(null)
    setRunning(true)
    write('info', `${positionRef.current.symbol}: resuming the open trade.`)
    const work = carry(positionRef.current).catch((error) => {
      setHalt(error.message)
      write('stop', error.message)
    })
    loopRef.current = work
    await work
    setRunning(false)
    setPhase('idle')
  }

  /** Sells the coins of a trade stuck before its bridge back on the chain they were bought on. */
  const unwind = async () => {
    const current = positionRef.current
    if (!unlocked) return toast('Unlock the wallet first', 'error')
    if (current?.stage !== 'bridge') return
    if (!window.confirm(`Sell the ${current.symbol} back on ${LAUNCH_CHAINS[current.cheap].name} instead of bridging them?`)) return
    setBusy('unwind')
    try {
      const closed = await unwindPosition(keyRef.current, current, numeric(latest.current.settings), { save: keep, log: write })
      setHalt(null)
      closeTrade(closed)
    } catch (error) {
      write('stop', error.shortMessage || error.message)
    } finally {
      setBusy(null)
    }
  }

  const forget = () => {
    const current = positionRef.current
    if (!current) return
    const where = current.stage === 'buy' ? 'any coins already bought stay' : current.stage === 'bridge' ? `the coins stay on ${LAUNCH_CHAINS[current.cheap].name}` : `the coins land or stay on ${LAUNCH_CHAINS[current.dear].name}`
    if (!window.confirm(`Stop tracking this ${current.symbol} trade? Nothing is sent; ${where} in the bot wallet, and "Sell all" can turn them back into ETH.`)) return
    keep(null)
    setHalt(null)
    write('info', `${current.symbol}: stopped tracking the open trade.`)
  }

  /** Stops the bot, lets a trade in flight finish, then sells the bot wallet's whole stock of every token back to ETH. */
  const sellAll = async () => {
    if (!unlocked) return toast('Unlock the wallet first', 'error')
    if (isOpen(positionRef.current)) return toast('A bridge trade is open: finish, sell back or forget it first', 'error')
    if (!window.confirm('Stop the bot and sell everything its wallet holds of every token, on every chain, back to ETH?')) return
    setBusy('sell')
    if (running) stop('Stopped by you, to sell everything.', 'info')
    await loopRef.current
    try {
      for (const entry of tokens) {
        const results = await sellAllTarget(keyRef.current, toTarget(entry), numeric(latest.current.settings))
        if (!results.length) write('info', `${entry.symbol}: nothing to sell.`)
        for (const result of results) {
          const where = LAUNCH_CHAINS[result.key].name
          if (result.error) write('stop', `${entry.symbol}: could not sell on ${where}: ${result.error}`)
          else write('done', `${entry.symbol}: sold ${formatAmount(result.amount, { decimals: entry.decimals ?? 18 })} on ${where} (${shortAddress(result.hash)})`)
        }
      }
    } catch (error) {
      // An unclear send: stop there, as a trade would
      write('stop', error.message)
    } finally {
      setBusy(null)
      onTraded()
    }
  }

  return {
    running,
    phase,
    nextScanAt,
    busy,
    log,
    clearLog: () => setLog([]),
    totals,
    scans,
    position,
    lastTrade,
    halt,
    start,
    stop: () => stop('Stopped by you.', 'info'),
    resume,
    unwind,
    forget,
    sellAll,
  }
}
