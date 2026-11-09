'use client'

import { useEffect, useState } from 'react'
import clsx from 'clsx'
import {
  ArrowCounterClockwiseIcon,
  ArrowRightIcon,
  ArrowSquareOutIcon,
  BroomIcon,
  CheckIcon,
  HandCoinsIcon,
  MapPinIcon,
  PlayIcon,
  ShoppingCartSimpleIcon,
  StopIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Rise } from 'cube-motion/react'
import EmptyState from '@/components/ui/EmptyState'
import InfoHint from '@/components/ui/InfoHint'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { Spinner } from '@/components/Loading'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { STAGES, isOpen, minutesSince } from '@/lib/launchpad/botBridge'
import { ethText } from '@/lib/launchpad/botEngine'
import { formatAmount, formatBps, formatUsd, shortAddress } from '@/lib/launchpad/format'
import styles from './Dashboard.module.scss'

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })
const seconds = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'second', unitDisplay: 'narrow' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' })

/** The time, ticking once a second while `active`. */
function useNow(active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

const signed = (wei) => `${wei < 0n ? '−' : '+'}${ethText(wei)}`
const usdOf = (wei, usd) => (usd && wei != null ? formatUsd((Number(wei < 0n ? -wei : wei) / 1e18) * usd) : null)
const tone = (wei) => (wei == null ? null : wei > 0n ? styles.up : wei < 0n ? styles.down : null)

const PHASES = {
  scanning: 'Scanning prices',
  waiting: 'Waiting for the next scan',
  trading: 'Trading both legs',
  buy: 'Buying',
  bridge: 'Sending over CCIP',
  flight: 'Coins in flight',
  sell: 'Selling on arrival',
}

// --- Control deck ---

/** The bot at a glance: what it is doing, the button that starts or stops it, and what it holds and made. */
export function ControlDeck({ runner, settings, chains, balances, usd, canStart, startHint, unlocked }) {
  const { running, phase, nextScanAt, totals, busy, position } = runner
  const now = useNow(Boolean(nextScanAt))
  const bridge = settings.strategy === 'bridge'
  const open = isOpen(position)
  const state = running ? 'running' : open ? 'paused' : 'idle'
  const title = running ? (PHASES[phase] ?? 'Running') : open ? 'Trade paused' : 'Idle'
  const detail =
    running && nextScanAt
      ? `Next scan in ${seconds.format(Math.max(0, Math.ceil((nextScanAt - now) / 1000)))}`
      : running && open
        ? `${position.symbol}: ${LAUNCH_CHAINS[position.cheap].shortName} → ${LAUNCH_CHAINS[position.dear].shortName}`
        : open
          ? 'Resume it below to finish the trade'
          : startHint

  return (
    <section className={clsx(styles.deck, styles[`deck--${state}`])} aria-label="Bot controls">
      <div className={styles.deck__top}>
        <div className={styles.deck__status}>
          <span className={clsx(styles.pulse, styles[`pulse--${state}`])} aria-hidden="true" />
          <div className={styles.deck__text}>
            <strong>
              {title}
              {settings.paper && <em className={styles.chip}>Paper</em>}
            </strong>
            <span aria-live="polite">{detail}</span>
          </div>
        </div>
        <div className={styles.deck__actions}>
          {running ? (
            <button type="button" className={styles.stop} onClick={runner.stop}>
              <StopIcon size={16} weight="fill" aria-hidden="true" /> Stop
            </button>
          ) : (
            <button type="button" className={styles.start} onClick={runner.start} disabled={!canStart || Boolean(busy)}>
              <PlayIcon size={16} weight="fill" aria-hidden="true" /> {open ? 'Resume and run' : settings.paper ? 'Start paper run' : 'Start live'}
            </button>
          )}
          {unlocked && (
            <button type="button" className={styles.ghost} onClick={runner.sellAll} disabled={Boolean(busy) || open}>
              {busy === 'sell' ? <Spinner size={14} color="currentColor" label="Selling" /> : 'Sell all'}
            </button>
          )}
        </div>
      </div>

      <p className={styles.deck__route}>
        {bridge ? (
          <span className={styles.deck__mode}>
            <img src="/launchpad/chainlink.svg" alt="" width={14} height={14} />
            Buy, bridge over Chainlink CCIP{settings.bridgeSpeed === 'any' ? ' (fast, else finality)' : ' (fast only)'}, sell on arrival
          </span>
        ) : (
          <span className={styles.deck__mode}>Hold a stock on every chain and trade both legs at once</span>
        )}
        <span className={styles.deck__chains}>
          {chains.map((key) => (
            <img key={key} src={LAUNCH_CHAINS[key].iconUrl} alt={LAUNCH_CHAINS[key].name} title={LAUNCH_CHAINS[key].name} width={18} height={18} />
          ))}
        </span>
      </p>

      <ul className={styles.purse} aria-label="Bot wallet ETH by chain">
        {LAUNCH_CHAIN_KEYS.filter((key) => chains.includes(key)).map((key) => (
          <li key={key} className={clsx(balances && !(balances[key]?.eth > 0n) && styles['purse--empty'])} title={`ETH on ${LAUNCH_CHAINS[key].name}`}>
            <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={16} height={16} />
            <span>{LAUNCH_CHAINS[key].shortName}</span>
            <strong>{balances ? ethText(balances[key]?.eth ?? 0n) : '…'}</strong>
          </li>
        ))}
      </ul>

      <dl className={styles.stats}>
        <div className={styles.stat}>
          <dt>{settings.paper ? 'Trades found' : 'Trades'}</dt>
          <dd>{new Intl.NumberFormat().format(totals.trades)}</dd>
        </div>
        <div className={styles.stat}>
          <dt>Spent on buys</dt>
          <dd>{ethText(totals.spent)}</dd>
        </div>
        <div className={styles.stat}>
          <dt>
            Result{' '}
            <InfoHint label="result">
              {bridge && !settings.paper
                ? 'Measured from each closed trade’s receipts: ETH back from the sale, less the buy, the CCIP fee and every transaction’s gas.'
                : 'From each trade’s quotes at the time, after fees, gas and slippage; the chain decides the real figure.'}
            </InfoHint>
          </dt>
          <dd className={tone(totals.net)}>
            {signed(totals.net)}
            {usdOf(totals.net, usd) && <small>{usdOf(totals.net, usd)}</small>}
          </dd>
        </div>
      </dl>
    </section>
  )
}

// --- The open trade as a pipeline ---

const NODES = [
  { stage: 'buy', label: 'Buy', icon: ShoppingCartSimpleIcon },
  { stage: 'bridge', label: 'Bridge', icon: null },
  { stage: 'flight', label: 'Land', icon: MapPinIcon },
  { stage: 'sell', label: 'Sell', icon: HandCoinsIcon },
]

const upperMinutes = (range) => Number(String(range ?? '').split(/[–-]/).pop()) || null

/** One trade's journey, buy to sale, with its links, numbers and the actions a stuck trade needs. */
export function TradePipeline({ runner, settings, usd, unlocked }) {
  const { position, lastTrade, running, busy, halt } = runner
  const shown = position ?? lastTrade
  const open = isOpen(shown)
  const now = useNow(open && (shown?.stage === 'flight' || shown?.stage === 'sell'))

  if (!shown) {
    return (
      <section className={styles.card}>
        <header className={styles.card__head}>
          <h2>Trade</h2>
        </header>
        <EmptyState size="sm">
          {settings.strategy === 'bridge'
            ? 'No trade open. When a gap pays for both fees, the CCIP fee and gas, the bot buys, bridges and sells here, one trade at a time.'
            : 'The hold-stock strategy trades both legs at once; its trades show in the activity below.'}
        </EmptyState>
      </section>
    )
  }

  const from = LAUNCH_CHAINS[shown.cheap]
  const to = LAUNCH_CHAINS[shown.dear]
  const unwound = shown.stage === 'unwound'
  const index = open ? STAGES.indexOf(shown.stage) : STAGES.length
  const failed = open && Boolean(shown.error)
  const expected = upperMinutes(shown.minutes)
  const elapsed = shown.sentAt ? ((shown.landedAt ?? now) - shown.sentAt) / 60_000 : 0
  const progress = expected ? Math.min(1, elapsed / expected) : 0

  const nodeState = (i) => {
    if (unwound) return i === 0 ? 'done' : i === 3 ? 'done' : 'skipped'
    if (i < index) return 'done'
    if (i === index) return failed ? 'failed' : running ? 'active' : 'paused'
    return 'todo'
  }

  const meta = {
    buy: (
      <>
        <img src={from.iconUrl} alt="" width={14} height={14} /> {ethText(shown.ethIn)} on {from.shortName}
      </>
    ),
    bridge: <>{shown.fast ? 'Fast' : 'Finality'} · ~{shown.minutes} min</>,
    flight:
      shown.stage === 'flight' ? (
        <>
          {minutesSince(shown.sentAt)} of ~{shown.minutes} min
        </>
      ) : (
        <>
          <img src={to.iconUrl} alt="" width={14} height={14} /> on {to.shortName}
        </>
      ),
    sell: unwound ? <>Sold back on {from.shortName}</> : <>on {to.shortName}</>,
  }
  const links = {
    buy: shown.hashes.buy && `${from.explorer}/tx/${shown.hashes.buy}`,
    bridge: shown.hashes.bridge && `https://ccip.chain.link/tx/${shown.hashes.bridge}`,
    sell: shown.hashes.sell && `${(unwound ? from : to).explorer}/tx/${shown.hashes.sell}`,
  }

  return (
    <Rise as="section" key={shown.id} className={clsx(styles.card, styles.trade)}>
      <header className={styles.card__head}>
        <h2>{open ? 'Trade in progress' : 'Last trade'}</h2>
        <span className={styles.trade__pair}>
          ${shown.symbol}
          <img src={from.iconUrl} alt={from.name} width={16} height={16} />
          <ArrowRightIcon size={12} aria-hidden="true" />
          <img src={to.iconUrl} alt={to.name} width={16} height={16} />
        </span>
        {!open && shown.net != null && (
          <span className={clsx(styles.result, shown.net >= 0n ? styles['result--up'] : styles['result--down'])}>{signed(shown.net)}</span>
        )}
      </header>

      <ol className={styles.pipe}>
        {NODES.map((node, i) => {
          const state = nodeState(i)
          const Icon = node.icon
          return (
            <li key={node.stage} className={clsx(styles.pipe__node, styles[`pipe__node--${state}`])}>
              <span className={styles.pipe__dot}>
                {state === 'active' ? (
                  <Spinner size={16} color="currentColor" label={node.label} />
                ) : state === 'done' ? (
                  <CheckIcon size={16} weight="bold" aria-hidden="true" />
                ) : state === 'failed' ? (
                  <WarningCircleIcon size={18} weight="fill" aria-hidden="true" />
                ) : Icon ? (
                  <Icon size={16} aria-hidden="true" />
                ) : (
                  <img src="/launchpad/chainlink.svg" alt="" width={16} height={16} />
                )}
              </span>
              <span className={styles.pipe__text}>
                <strong>{unwound && node.stage === 'sell' ? 'Sell back' : node.label}</strong>
                <span>{state === 'skipped' ? 'Skipped' : meta[node.stage]}</span>
                {links[node.stage] && (
                  <a href={links[node.stage]} target="_blank" rel="noopener noreferrer">
                    {node.stage === 'bridge' ? 'CCIP explorer' : shortAddress(links[node.stage].split('/tx/')[1])} <ArrowSquareOutIcon size={11} aria-hidden="true" />
                  </a>
                )}
              </span>
              {node.stage === 'flight' && shown.stage === 'flight' && (
                <span className={styles.pipe__progress} aria-hidden="true">
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </span>
              )}
            </li>
          )
        })}
      </ol>

      <dl className={styles.facts}>
        <div>
          <dt>Coins</dt>
          <dd>{shown.amount != null ? formatAmount(shown.amount, { decimals: shown.decimals }) : `~${formatAmount(shown.quotedBuyOut, { decimals: shown.decimals })}`}</dd>
        </div>
        <div>
          <dt>CCIP fee</dt>
          <dd>{ethText(shown.ccipFee || shown.quotedFee || 0n)}</dd>
        </div>
        <div>
          <dt>Gas so far</dt>
          <dd>{ethText(shown.gas)}</dd>
        </div>
        <div>
          <dt>Expected</dt>
          <dd className={tone(shown.quotedNet)}>{signed(shown.quotedNet)}</dd>
        </div>
        {!open && (
          <div>
            <dt>Result</dt>
            <dd className={tone(shown.net)}>
              {shown.net != null ? signed(shown.net) : '—'}
              {usdOf(shown.net, usd) && <small>{usdOf(shown.net, usd)}</small>}
            </dd>
          </div>
        )}
        {shown.stage === 'flight' && expected && elapsed > expected * 2 && (
          <div className={styles.facts__wide}>
            <dt>Slow delivery</dt>
            <dd>Past twice the usual time. The coins are safe in CCIP; check the explorer.</dd>
          </div>
        )}
      </dl>

      {open && (shown.error || halt) && (
        <p className={styles.alert} role="alert">
          <WarningCircleIcon size={16} weight="fill" aria-hidden="true" /> {shown.error || halt}
        </p>
      )}

      {open && !running && (
        <div className={styles.trade__actions}>
          <button type="button" className={styles.start} onClick={runner.resume} disabled={!unlocked || Boolean(busy)}>
            <ArrowCounterClockwiseIcon size={16} aria-hidden="true" /> Resume trade
          </button>
          {shown.stage === 'bridge' && (
            <button type="button" className={styles.ghost} onClick={runner.unwind} disabled={!unlocked || Boolean(busy)}>
              {busy === 'unwind' ? <Spinner size={14} color="currentColor" label="Selling back" /> : `Sell back on ${from.shortName}`}
            </button>
          )}
          <button type="button" className={styles.text} onClick={runner.forget} disabled={Boolean(busy)}>
            <XIcon size={14} aria-hidden="true" /> Forget
          </button>
          {!unlocked && <span className={styles.muted}>Unlock the wallet to act on it.</span>}
        </div>
      )}
    </Rise>
  )
}

// --- Market board ---

/** The last scan of every token: its price on each chain, the gap, what a trade would net, and why it did or did not go. */
export function MarketBoard({ runner, targets, chains, usd }) {
  const { scans, running } = runner
  const now = useNow(running)
  if (!targets.length) return null
  return (
    <section className={styles.card}>
      <header className={styles.card__head}>
        <h2>Market</h2>
        <span className={styles.muted}>Price in ETH per coin on each chain, from the last scan</span>
      </header>
      <div className={styles.board} role="table" aria-label="Last scan of every coin">
        <div className={clsx(styles.board__row, styles.board__header)} role="row">
          <span role="columnheader">Coin</span>
          <span role="columnheader">Price on each chain</span>
          <span role="columnheader">Gap</span>
          <span role="columnheader">Est. net</span>
          <span role="columnheader">Status</span>
        </div>
        {targets.map((target) => {
          const scan = scans[target.id]
          const ready = scan && !scan.skip && scan.profitable
          const priced = chains.filter((key) => target.chains[key])
          return (
            <div key={target.id} role="row" className={clsx(styles.board__row, ready && styles['board__row--ready'])}>
              <span role="rowheader" className={styles.board__coin}>
                <strong>${target.symbol}</strong>
                {scan?.at && <small>{relative.format(-Math.max(0, Math.round((now - scan.at) / 1000)), 'second')}</small>}
              </span>
              <span role="cell" className={styles.board__prices}>
                {priced.map((key) => (
                  <span
                    key={key}
                    className={clsx(styles.price, scan?.cheap === key && styles['price--buy'], scan?.dear === key && styles['price--sell'])}
                    title={LAUNCH_CHAINS[key].name}
                  >
                    <img src={LAUNCH_CHAINS[key].iconUrl} alt={LAUNCH_CHAINS[key].shortName} width={14} height={14} />
                    {scan?.prices?.[key] ? formatAmount(scan.prices[key]) : '—'}
                    {scan?.cheap === key && <em>Buy</em>}
                    {scan?.dear === key && <em>Sell</em>}
                  </span>
                ))}
              </span>
              <span role="cell" className={styles.board__num} data-label="Gap">
                {scan?.gapBps != null ? formatBps(scan.gapBps) : '—'}
              </span>
              <span role="cell" className={clsx(styles.board__num, tone(scan?.net))} data-label="Est. net">
                {scan?.net != null ? signed(scan.net) : '—'}
                {scan?.net != null && usdOf(scan.net, usd) && <small>{usdOf(scan.net, usd)}</small>}
              </span>
              <span role="cell" className={styles.board__status}>
                {!scan ? (
                  <span className={styles.muted}>Not scanned yet</span>
                ) : ready ? (
                  <span className={styles.chip}>Trade</span>
                ) : (
                  <span className={styles.muted}>{scan.skip ?? 'Under the minimum profit'}</span>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// --- Activity log ---

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'trades', label: 'Trades' },
  { value: 'skips', label: 'Skips' },
  { value: 'problems', label: 'Problems' },
]
const MATCH = {
  all: () => true,
  trades: (kind) => ['trade', 'done', 'paper'].includes(kind),
  skips: (kind) => kind === 'skip',
  problems: (kind) => kind === 'stop',
}

export function ActivityLog({ runner }) {
  const [filter, setFilter] = useState('all')
  const entries = runner.log.filter((entry) => MATCH[filter](entry.kind))
  return (
    <section className={styles.card}>
      <header className={styles.card__head}>
        <h2>Activity</h2>
        <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} label="Show" size="sm" className={styles.card__filter} />
        <button type="button" className={styles.icon} onClick={runner.clearLog} disabled={!runner.log.length} aria-label="Clear the log" title="Clear the log">
          <BroomIcon size={16} aria-hidden="true" />
        </button>
      </header>
      <ol className={styles.log} aria-live="polite">
        {entries.length === 0 ? (
          <li className={styles.log__empty}>{runner.log.length ? 'Nothing of this kind yet.' : 'Nothing yet. Start the bot to see what it finds.'}</li>
        ) : (
          entries.map((entry, i) => (
            <li key={`${entry.at}-${i}`} className={styles[`log--${entry.kind}`]}>
              <time>{clock.format(entry.at)}</time>
              <span>{entry.text}</span>
            </li>
          ))
        )}
      </ol>
    </section>
  )
}
