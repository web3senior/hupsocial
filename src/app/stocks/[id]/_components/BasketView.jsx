'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { erc20Abi, formatUnits } from 'viem'
import { useReadContract } from 'wagmi'
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  BookOpenTextIcon,
  CopyIcon,
  RobotIcon,
  ShareNetworkIcon,
  ShieldCheckIcon,
  TrashIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import EmptyState from '@/components/ui/EmptyState'
import OptionPicker from '@/components/ui/OptionPicker'
import NativeDialog from '@/components/ui/NativeDialog'
import NewPost from '@/components/NewPost'
import { STOCK_ISSUERS, minLegUsdOf, themeFor } from '@/config/stocks'
import { useStockFee } from '@/hooks/stocks/useStockFee'
import { bpsLabel, minFundingUsd } from '@/lib/stocks/basket'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import Allocation from './Allocation'
import PlanRunner from './PlanRunner'
import StepTracker, { basketStep } from './StepTracker'
import styles from './BasketView.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const CADENCE_OPTIONS = [
  { value: 'daily', label: 'Daily', note: 'Checked every day' },
  { value: 'weekly', label: 'Weekly', note: 'Checked once a week' },
  { value: 'monthly', label: 'Monthly', note: 'Checked once a month' },
]
// How far a holding may drift from its target, in percentage points, before a rebalance is proposed
const BAND_OPTIONS = [200, 300, 500, 750, 1000, 1500, 2000].map((bps) => ({
  value: bps,
  label: `${bps / 100}% drift`,
  note: bps <= 300 ? 'Tight: more frequent, smaller rebalances' : bps >= 1000 ? 'Loose: fewer trades, wider swings' : 'Balanced',
}))
const SENTIMENT_LABELS = { positive: 'Positive', negative: 'Negative', mixed: 'Mixed', quiet: 'Quiet' }

const ago = (iso) => {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000)
  if (!Number.isFinite(minutes)) return ''
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return relative.format(Math.round(minutes / 60), 'hour')
  return relative.format(Math.round(minutes / 1440), 'day')
}

/** Inline citation links: [n1] [h2] → the evidence they name. */
function Cites({ ids, sources }) {
  if (!ids?.length) return null
  return (
    <span className={styles.cites}>
      {ids.map((id) => {
        const source = sources.get(id)
        if (!source) return null
        const external = /^https?:/.test(source.url)
        return (
          <a key={id} href={source.url} className={styles.cites__link} title={source.title} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {id}
          </a>
        )
      })}
    </span>
  )
}

const RISK_LABELS = { careful: 'Careful', balanced: 'Balanced', bold: 'Bold' }

/** The owner's own words, and the settings the AI read from them (or the owner set by hand). */
function BriefReading({ brief }) {
  const chips = [
    ...(brief.themes ?? []).map((id) => themeFor(id)?.label ?? id),
    ...(brief.include ?? []).map((ticker) => `Include $${ticker}`),
    ...(brief.exclude ?? []).map((ticker) => `No $${ticker}`),
    brief.risk && `${RISK_LABELS[brief.risk]} risk`,
    `Up to ${brief.maxHoldings} stocks`,
    `Max ${bpsLabel(brief.capBps)} per company`,
    `${bpsLabel(brief.cashBps)} cash`,
  ].filter(Boolean)
  return (
    <section className={styles.reading} aria-labelledby="reading-title">
      <h2 id="reading-title" className={styles.reading__title}>
        {brief.read ? 'How Hup read your brief' : 'The brief'}
      </h2>
      {brief.interests && <p className={styles.reading__quote}>“{brief.interests}”</p>}
      <ul className={styles.reading__chips}>
        {chips.map((chip) => (
          <li key={chip}>{chip}</li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The brief's limits at work, in two groups: the ones the agent refused to break (a pick held at
 * the cap, a request it would not carry out) and what the available stocks couldn't give.
 */
function Notices({ research, names }) {
  const held = [
    ...(research.capped ?? []).map((item) => `${names.get(item.address) ?? 'A pick'} scored ${bpsLabel(item.wouldBps)}; held at your cap of ${bpsLabel(item.heldBps)}.`),
    ...(research.refused ?? []),
    ...(research.notes ?? []),
  ]
  const unmet = (research.unmet ?? []).map((item) => item.reason)
  if (!held.length && !unmet.length) return null
  return (
    <section className={styles.notices} aria-labelledby="notices-title">
      <h3 id="notices-title" className={styles.notices__title}>
        <ShieldCheckIcon size={16} aria-hidden="true" /> Your limits, enforced
      </h3>
      {held.length > 0 && (
        <div className={styles.notices__group}>
          <h4>Held to your brief</h4>
          <ul>
            {held.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {unmet.length > 0 && (
        <div className={styles.notices__group}>
          <h4>Not possible with the stocks available</h4>
          <ul>
            {unmet.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Research({ research }) {
  const sources = useMemo(() => new Map((research.sources ?? []).map((source) => [source.id, source])), [research.sources])
  const sentiment = new Map((research.sentiment ?? []).map((item) => [item.ticker, item]))
  const list = (title, items) =>
    items?.length ? (
      <div className={styles.research__block}>
        <h4>{title}</h4>
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    ) : null

  return (
    <div className={styles.research}>
      {research.summary && <p className={styles.research__summary}>{research.summary}</p>}

      <div className={styles.research__block}>
        <h4>Why each pick</h4>
        <ul className={styles.picks}>
          {(research.picks ?? []).map((pick) => {
            const mood = sentiment.get(pick.ticker)
            return (
              <li key={pick.ticker} className={styles.picks__item}>
                <span className={styles.picks__head}>
                  <strong>{pick.ticker}</strong>
                  <span className={styles.picks__score}>fit {pick.score}/10</span>
                  {mood && (
                    <span className={styles.picks__mood}>
                      News {SENTIMENT_LABELS[mood.news] ?? mood.news}
                    </span>
                  )}
                </span>
                <span>
                  {pick.thesis} <Cites ids={pick.sources} sources={sources} />
                </span>
              </li>
            )
          })}
        </ul>
      </div>

      {research.facts?.length > 0 && (
        <div className={styles.research__block}>
          <h4>Facts</h4>
          <ul>
            {research.facts.map((fact) => (
              <li key={fact.text}>
                {fact.text} <Cites ids={fact.sources} sources={sources} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {list('Assumptions', research.assumptions)}
      {list('Opinions', research.opinions)}
      {list('Trade-offs', research.tradeoffs)}
      {list('Risks', research.risks)}

      {sources.size > 0 && (
        <details className={styles.sources}>
          <summary>Sources ({sources.size})</summary>
          <ol>
            {[...sources.values()].map((source) => (
              <li key={source.id}>
                <span className={styles.sources__id}>{source.id}</span>{' '}
                <a href={source.url} {...(/^https?:/.test(source.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  {source.title}
                </a>
                {source.published && <span className={styles.sources__date}> · {source.published.slice(0, 10)}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className={styles.research__fine}>
        {research.researchedAt ? `Researched ${ago(research.researchedAt)}. ` : ''}AI research can be wrong. Information only, not financial advice.
      </p>
    </div>
  )
}

/** The full research in a popup: mounted to open, unmounted once its closing animation ends. */
function ResearchDialog({ research, onExited }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    dialogRef.current?.open()
  }, [])
  return (
    <NativeDialog ref={dialogRef} className={styles.researchDialog} lightDismiss aria-labelledby="research-title" onExited={onExited}>
      <header className={styles.researchDialog__head}>
        <h2 id="research-title" className={styles.researchDialog__title}>
          The research
        </h2>
        <button type="button" className={styles.researchDialog__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
          <XIcon size={18} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.researchDialog__body}>
        <Research research={research} />
      </div>
    </NativeDialog>
  )
}

/** The research folded to its summary and counts; the whole of it opens in a popup. */
function ResearchCard({ research }) {
  const [open, setOpen] = useState(false)
  const picks = research.picks?.length ?? 0
  const sources = research.sources?.length ?? 0
  const meta = [
    `${picks} pick${picks === 1 ? '' : 's'}`,
    sources ? `${sources} source${sources === 1 ? '' : 's'}` : null,
    research.researchedAt ? `researched ${ago(research.researchedAt)}` : null,
  ].filter(Boolean)

  return (
    <section className={styles.researchCard} aria-labelledby="research-card-title">
      {open && <ResearchDialog research={research} onExited={() => setOpen(false)} />}
      <div className={styles.researchCard__text}>
        <h2 id="research-card-title" className={styles.section__title}>
          <BookOpenTextIcon size={18} aria-hidden="true" /> The research
        </h2>
        {research.summary && <p className={styles.researchCard__summary}>{research.summary}</p>}
        <p className={styles.researchCard__meta}>{meta.join(' · ')}</p>
      </div>
      <button type="button" className={styles.researchCard__open} onClick={() => setOpen(true)}>
        Read the research
      </button>
    </section>
  )
}

/**
 * Money into a basket: the first approval of a proposal (with the eligibility confirmation), or a
 * top-up of a live basket. Either way the stablecoin stays in the owner's wallet until the trade
 * plan spends it; this only tells the basket how much of it is basket money.
 */
function FundPanel({ basket, issuer, wallet, request, onFunded, cashUsd = 0 }) {
  const fee = useStockFee(issuer.chainId)
  const topUp = basket.status === 'active'
  const minLegUsd = minLegUsdOf(basket.issuer)
  const minimum = minFundingUsd(basket.targets, minLegUsd)
  const [amount, setAmount] = useState(basket.brief.amountUsd ? String(basket.brief.amountUsd) : '')
  const [eligible, setEligible] = useState(topUp)
  const [busy, setBusy] = useState(false)
  const { data: balance } = useReadContract({
    address: issuer.cash.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [wallet],
    chainId: issuer.chainId,
    query: { enabled: Boolean(wallet) },
  })
  const held = balance === undefined ? null : Number(formatUnits(balance, issuer.cash.decimals))
  // A top-up can only claim stablecoin the basket doesn't already count as its own
  const free = held === null ? null : Math.max(0, held - (topUp ? cashUsd : 0))
  const value = Number(amount)
  const tooMuch = free !== null && value > free
  const tooLittle = !topUp && value > 0 && value < minimum
  const valid = Number.isFinite(value) && value > 0 && !tooMuch && !tooLittle
  const cantAfford = !topUp && held !== null && held < minimum

  const fund = async () => {
    setBusy(true)
    try {
      const body = topUp ? { action: 'settings', addCashUsd: value } : { action: 'activate', amountUsd: value }
      await request(`/api/v1/stocks/baskets/${basket.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      setAmount('')
      await onFunded()
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="fund-title">
      <h3 id="fund-title" className={styles.section__title}>
        {topUp ? 'Add funds' : 'Approve: how much to invest'}
      </h3>
      {!topUp && (
        <p className={styles.panel__lead}>
          Nothing moves yet. Next you review the trades this amount buys, with prices and fees, and sign them in your wallet.
        </p>
      )}
      <label className={styles.panel__field}>
        <span>
          {topUp ? `How much more ${issuer.cash.symbol}` : `How much ${issuer.cash.symbol} to put in`}
          {!topUp && ` (at least ${usd.format(minimum)})`}
        </span>
        <input
          className={styles.panel__input}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ''))}
          placeholder={String(Math.max(minimum, 50))}
        />
        <small className={clsx((tooMuch || tooLittle || cantAfford) && styles['panel__hint--alert'])}>
          {held === null
            ? `Funded from your ${issuer.cash.symbol} on ${issuer.chainName}.`
            : topUp
              ? `${usd.format(free)} ${issuer.cash.symbol} in your wallet on ${issuer.chainName} isn't in this basket yet.`
              : `You have ${usd.format(held)} ${issuer.cash.symbol} on ${issuer.chainName}.`}
          {cantAfford && ` Get ${issuer.cash.symbol} on ${issuer.chainName} first: this basket needs ${usd.format(minimum)} so its smallest holding is a ${usd.format(minLegUsd)} trade.`}
          {tooLittle && !cantAfford && ` Below ${usd.format(minimum)} the smallest holding would be under a ${usd.format(minLegUsd)} trade.`}
          {!topUp && ` ${bpsLabel(basket.targets.cashBps)} stays as cash.`}
          {fee.bps > 0 ? ` Hup charges ${fee.bps / 100}% per trade, shown before you sign.` : ''}
        </small>
      </label>
      {!topUp && (
        <label className={styles.panel__check}>
          <input type="checkbox" checked={eligible} onChange={(event) => setEligible(event.target.checked)} />
          <span>I am not a U.S. person and not in a restricted jurisdiction. {issuer.restricted}</span>
        </label>
      )}
      <button type="button" className={styles.panel__primary} disabled={!valid || !eligible || busy} onClick={fund}>
        {busy ? <Spinner size={16} label="Saving" /> : null} {topUp ? 'Add to basket' : 'Continue to trades'}
      </button>
    </section>
  )
}

function SettingsPanel({ basket, request, onSaved }) {
  const [busy, setBusy] = useState(false)
  const save = async (change) => {
    setBusy(true)
    try {
      await request(`/api/v1/stocks/baskets/${basket.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'settings', ...change }) })
      await onSaved()
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.panel} aria-labelledby="settings-title" aria-busy={busy}>
      <h3 id="settings-title" className={styles.section__title}>
        <RobotIcon size={18} aria-hidden="true" /> Rebalancing agent
      </h3>
      <p className={styles.panel__lead}>
        The agent checks this basket on your schedule. When a holding drifts past your limit or grows over your cap, it prepares the trades that bring it back and notifies you.
        It never trades on its own: you approve each rebalance with one signature.
      </p>
      <div className={styles.panel__row}>
        <div className={styles.panel__field}>
          <span>Check for drift</span>
          <OptionPicker
            value={basket.brief.cadence}
            onChange={(cadence) => !busy && save({ cadence })}
            options={CADENCE_OPTIONS}
            ariaLabel="Check for drift"
            triggerClassName={styles.panel__input}
          />
        </div>
        <div className={styles.panel__field}>
          <span>Propose a rebalance past</span>
          <OptionPicker
            value={basket.brief.bandBps}
            onChange={(bandBps) => !busy && save({ bandBps: Number(bandBps) })}
            options={BAND_OPTIONS}
            ariaLabel="Propose a rebalance past"
            triggerClassName={styles.panel__input}
          />
        </div>
      </div>
      <label className={styles.panel__check}>
        <input type="checkbox" checked={basket.isPublic} disabled={busy} onChange={(event) => save({ isPublic: event.target.checked })} />
        <span>Show this basket on Hup so others can copy it (amounts stay private)</span>
      </label>
    </section>
  )
}

/** /stocks/[id]: one basket, as its owner manages it or as anyone else reads and copies it. */
export default function BasketView({ id }) {
  const router = useRouter()
  const session = useStocksSession()
  const { request } = session
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [universe, setUniverse] = useState(new Map())
  const [planning, setPlanning] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [confirmingArchive, setConfirmingArchive] = useState(false)
  const [planKey, setPlanKey] = useState(0)
  // The draft text while the share composer is open, null otherwise
  const [sharing, setSharing] = useState(null)

  const load = useCallback(async () => {
    try {
      const next = session.session ? await request(`/api/v1/stocks/baskets/${id}`) : await stocksRequest(`/api/v1/stocks/baskets/${id}`, null)
      setData(next)
      setError(null)
      return next
    } catch (caught) {
      setError(caught.message)
      return null
    }
  }, [id, request, session.session])

  useEffect(() => {
    // load() sets state only after its request resolves, which the rule cannot see through
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const issuerKey = data?.basket?.issuer
  useEffect(() => {
    if (!issuerKey) return
    stocksRequest(`/api/v1/stocks/universe?issuer=${issuerKey}`, null)
      .then((result) => setUniverse(new Map(result.stocks.map((stock) => [stock.address, stock]))))
      .catch(() => {})
  }, [issuerKey])

  if (error) return <EmptyState size="lg">{error}</EmptyState>
  if (!data) return <Spinner size={24} label="Loading basket" />

  const { basket, isOwner, position, trades } = data
  const issuer = STOCK_ISSUERS[basket.issuer]
  const research = basket.research ?? {}
  const picks = new Map((research.picks ?? []).map((pick) => [pick.address, pick]))
  const held = new Map((position?.holdings ?? []).map((holding) => [holding.address, holding]))
  const currentOf = new Map(position?.drift?.rows?.map((row) => [row.address, row.currentBps]) ?? [])
  const rows = basket.targets.weights.map((weight) => {
    const stock = universe.get(weight.address)
    return {
      address: weight.address,
      targetBps: weight.bps,
      currentBps: position ? currentOf.get(weight.address) ?? 0 : undefined,
      ticker: stock?.ticker ?? picks.get(weight.address)?.ticker ?? held.get(weight.address)?.ticker ?? '?',
      name: stock?.name ?? picks.get(weight.address)?.name ?? held.get(weight.address)?.name ?? '',
      logo: stock?.logo ?? picks.get(weight.address)?.logo ?? held.get(weight.address)?.logo ?? null,
    }
  })
  const names = new Map(rows.map((row) => [row.address, row.ticker]))
  const currentCashBps = position && position.totalUsd > 0 ? Math.round((position.cashUsd / position.totalUsd) * 10_000) : undefined

  // Opens the composer with text only, a first draft the owner edits: the picks as cashtags with
  // their weights, the reasons, and the basket's link last, which the post renders as its link
  // preview and where readers find the sources and the copy button. News sources stay off the
  // text: a second URL would compete with the basket link for the preview.
  const share = () => {
    const picksLine = rows.map((row) => `$${row.ticker} ${bpsLabel(row.targetBps)}`).join(' · ')
    const reasons = (research.picks ?? [])
      .slice(0, 3)
      .filter((pick) => pick.thesis)
      .map((pick) => `• $${pick.ticker}: ${pick.thesis}`)
    const draft = [
      `My ${basket.name}: ${picksLine}, ${bpsLabel(basket.targets.cashBps)} in ${issuer.cash.symbol}.`,
      research.summary,
      reasons.length ? `Why:\n${reasons.join('\n')}` : '',
      `Max ${bpsLabel(basket.brief.capBps)} per company. Research, sources and a copy button:`,
      `${window.location.origin}/stocks/${basket.id}`,
    ]
      .filter(Boolean)
      .join('\n\n')
    setSharing(draft)
  }

  const copy = async () => {
    const token = session.session || (await session.signIn().catch(() => null))
    if (!token) return
    try {
      const { basket: copied } = await stocksRequest('/api/v1/stocks/baskets', token, { method: 'POST', body: JSON.stringify({ copyFrom: basket.id }) })
      router.push(`/stocks/${copied.id}`)
    } catch (caught) {
      toast(caught.message, 'error')
    }
  }

  const refresh = async () => {
    setRefreshing(true)
    try {
      await request(`/api/v1/stocks/baskets/${basket.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'refresh' }) })
      await load()
      toast('Research updated. Review the new targets, then rebalance.', 'success')
    } catch (caught) {
      toast(caught.message, 'error')
    } finally {
      setRefreshing(false)
    }
  }

  // Two presses: the first arms it and says what happens, the second archives
  const archive = async () => {
    if (!confirmingArchive) {
      setConfirmingArchive(true)
      return
    }
    try {
      await request(`/api/v1/stocks/baskets/${basket.id}`, { method: 'DELETE' })
      router.push('/stocks')
    } catch (caught) {
      toast(caught.message, 'error')
    }
  }

  return (
    <div className={styles.view}>
      {sharing !== null && <NewPost text={sharing} onClose={() => setSharing(null)} />}
      <Link href="/stocks" className={styles.view__back}>
        <ArrowLeftIcon size={14} aria-hidden="true" /> Stock baskets
      </Link>

      <header className={styles.head}>
        <div className={styles.head__text}>
          <h1 className={styles.head__title}>{basket.name}</h1>
          <p className={styles.head__meta}>
            {issuer.label} tokenized stocks on {issuer.chainName} · max {bpsLabel(basket.brief.capBps)} per company
            {basket.copiedFrom ? ' · copied basket' : ''}
          </p>
        </div>
        <div className={styles.head__actions}>
          {isOwner && basket.isPublic && (
            <button type="button" className={styles.head__button} onClick={share}>
              <ShareNetworkIcon size={15} aria-hidden="true" /> Share
            </button>
          )}
          {!isOwner && (
            <button type="button" className={clsx(styles.head__button, styles['head__button--primary'])} onClick={copy}>
              <CopyIcon size={15} aria-hidden="true" /> Copy this basket
            </button>
          )}
          {isOwner && (
            <button type="button" className={styles.head__button} onClick={refresh} disabled={refreshing}>
              {refreshing ? <Spinner size={14} label="Researching" /> : <ArrowClockwiseIcon size={15} aria-hidden="true" />} Re-read the market
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              className={styles.head__button}
              onClick={archive}
              onBlur={() => setConfirmingArchive(false)}
              aria-label={confirmingArchive ? 'Confirm archive. Your stocks stay in your wallet.' : 'Archive basket'}
            >
              <TrashIcon size={15} aria-hidden="true" />
              {confirmingArchive ? 'Archive? Stocks stay in your wallet' : null}
            </button>
          )}
        </div>
      </header>

      {isOwner && <StepTracker current={basketStep(basket, position)} />}

      <BriefReading brief={basket.brief} />

      {isOwner && position && (
        <section className={styles.stats} aria-label="Position">
          <div>
            <span>Value</span>
            <strong>{usd.format(position.totalUsd)}</strong>
          </div>
          <div>
            <span>Cash</span>
            <strong>{usd.format(position.cashUsd)}</strong>
          </div>
          <div>
            <span>Largest drift</span>
            <strong className={clsx(position.drift.needsRebalance && styles['stats__value--alert'])}>{bpsLabel(position.drift.maxDriftBps)}</strong>
          </div>
        </section>
      )}

      <section className={styles.section} aria-labelledby="allocation-title">
        <h2 id="allocation-title" className={styles.section__title}>
          Allocation
        </h2>
        <Allocation
          rows={rows}
          cashBps={basket.targets.cashBps}
          currentCashBps={currentCashBps}
          capBps={basket.brief.capBps}
          cashSymbol={issuer.cash.symbol}
          capped={research.capped}
        />
        <Notices research={research} names={names} />
      </section>

      {isOwner && basket.status === 'proposed' && <FundPanel basket={basket} issuer={issuer} wallet={session.address} request={request} onFunded={async () => { await load(); setPlanning(true) }} />}

      {isOwner && basket.status === 'active' && (
        <>
          {position?.drift?.needsRebalance && !planning && (
            <p className={styles.alert} role="status">
              <WarningCircleIcon size={16} aria-hidden="true" />
              {position.drift.overCap.length ? 'A holding grew past your cap. ' : `Holdings drifted past ${bpsLabel(basket.brief.bandBps)}. `}
              Review the plan to bring them back.
            </p>
          )}
          {planning ? (
            <PlanRunner key={planKey} basket={basket} chainId={issuer.chainId} account={session.address} request={request} onDone={load} onClose={() => setPlanning(false)} />
          ) : (
            <button type="button" className={styles.planButton} onClick={() => setPlanning(true)}>
              {position?.totalUsd > position?.cashUsd ? 'Review rebalance plan' : 'Buy the basket'}
            </button>
          )}
          <FundPanel
            basket={basket}
            issuer={issuer}
            wallet={session.address}
            request={request}
            cashUsd={position?.cashUsd ?? basket.cashUsd}
            onFunded={async () => {
              await load()
              // A fresh plan: the open one was made before the money arrived
              setPlanKey((key) => key + 1)
              setPlanning(true)
            }}
          />
          <SettingsPanel basket={basket} request={request} onSaved={load} />
        </>
      )}

      <ResearchCard research={research} />

      {isOwner && trades?.length > 0 && (
        <section className={styles.section} aria-labelledby="trades-title">
          <h2 id="trades-title" className={styles.section__title}>
            Trades
          </h2>
          <ul className={styles.trades}>
            {trades.map((trade) => (
              <li key={`${trade.txHash}-${trade.token}`}>
                <span className={clsx(styles.trades__side, styles[`trades__side--${trade.side}`])}>{trade.side}</span>
                <span>{names.get(trade.token) ?? trade.token.slice(0, 8)}</span>
                <span>{usd.format(trade.usd)}</span>
                <span className={styles.trades__when}>{ago(trade.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
