'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConfig } from 'wagmi'
import clsx from 'clsx'
import { CheckCircleIcon, WarningIcon, XCircleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { LEG_STATES, useBasketExecution, walletCanBatch } from '@/hooks/stocks/useBasketExecution'
import { useStockFee } from '@/hooks/stocks/useStockFee'
import styles from './PlanRunner.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })

/** The fee line shown before anything is signed: Hup's cut (the router's own rate), in percent and in dollars for this plan. */
const feeSentence = (legs, bps) => {
  const routing = 'Each trade takes the better of Hup’s direct Aerodrome route and KyberSwap; the pools’ own small fees are in the price.'
  if (!bps) return `Hup takes no fee on these trades. ${routing}`
  const total = legs.reduce((sum, leg) => sum + leg.usd, 0)
  return `Hup's fee is ${bps / 100}% per trade, about ${usd.format((total * bps) / 10_000)} for this plan. ${routing}`
}

const signLabel = (count, batch) => {
  if (count === 1) return 'Approve 1 trade'
  return batch ? `Approve ${count} trades together` : `Approve ${count} trades`
}

/**
 * The rebalance (or first buy) as a list of legs the owner signs in order. The plan is read fresh
 * each time this opens, and again after a run, since every trade changes what the next should be.
 */
export default function PlanRunner({ basket, chainId, account, request, onDone, onClose }) {
  const fee = useStockFee(chainId)
  const [plan, setPlan] = useState(null)
  const [loadError, setLoadError] = useState(null)
  // Whether this wallet signs the whole plan at once (EIP-5792); null while asking it
  const [batch, setBatch] = useState(null)
  const config = useConfig()
  const execution = useBasketExecution({ basketId: basket.id, chainId, account, request })

  useEffect(() => {
    let live = true
    walletCanBatch(config, { account, chainId }).then((result) => live && setBatch(result))
    return () => {
      live = false
    }
  }, [config, account, chainId])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      setPlan(await request(`/api/v1/stocks/baskets/${basket.id}/plan`))
    } catch (error) {
      setLoadError(error.message)
    }
  }, [basket.id, request])

  useEffect(() => {
    // load() sets state only after its request resolves, which the rule cannot see through
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const start = async () => {
    const finished = await execution.run(plan, { batch: Boolean(batch) })
    await onDone?.()
    if (finished) setPlan(null)
    await load()
  }

  const legs = execution.legs.length ? execution.legs : plan?.legs ?? []

  return (
    <section className={styles.runner} aria-labelledby="plan-title">
      <header className={styles.runner__head}>
        <h3 id="plan-title" className={styles.runner__title}>
          Trade plan
        </h3>
        {onClose && !execution.running && (
          <button type="button" className={styles.runner__link} onClick={onClose}>
            Close
          </button>
        )}
      </header>

      {!plan && !loadError && <Spinner size={20} label="Planning trades" />}
      {loadError && <p className={styles.runner__error}>{loadError}</p>}

      {plan?.warnings?.map((warning) => (
        <p key={warning} className={styles.runner__warning}>
          <WarningIcon size={16} aria-hidden="true" /> {warning}
        </p>
      ))}

      {legs.length > 0 && (
        <ol className={styles.runner__legs}>
          {legs.map((leg, index) => (
            <li key={`${leg.side}-${leg.address}-${index}`} className={clsx(styles.leg, leg.state && styles[`leg--${leg.state}`])}>
              <span className={clsx(styles.leg__side, styles[`leg__side--${leg.side}`])}>{leg.side === 'buy' ? 'Buy' : 'Sell'}</span>
              <span className={styles.leg__what}>
                <strong>{leg.ticker}</strong> {usd.format(leg.usd)}
                {leg.quote?.tool && <span className={styles.leg__via}> via {leg.quote.tool}</span>}
                {leg.quote?.fees?.length > 0 && (
                  <span className={styles.leg__via} title={leg.quote.fees.map((fee) => `${fee.name}: ${usd.format(fee.usd)}`).join('\n')}>
                    {' '}
                    · fees {usd.format(leg.quote.feesUsd)}
                  </span>
                )}
              </span>
              <span className={styles.leg__state}>
                {leg.state === 'done' && <CheckCircleIcon size={16} weight="fill" aria-hidden="true" />}
                {leg.state === 'failed' && <XCircleIcon size={16} weight="fill" aria-hidden="true" />}
                {leg.state && !['done', 'failed', 'waiting'].includes(leg.state) && <Spinner size={14} label={LEG_STATES[leg.state]} />}
                {leg.state ? LEG_STATES[leg.state] : ''}
              </span>
              {leg.error && <span className={styles.leg__error}>{leg.error}</span>}
            </li>
          ))}
        </ol>
      )}

      {plan?.legs?.length > 0 && (
        <div className={styles.runner__actions}>
          <p className={styles.runner__fine}>
            {batch && plan.legs.length > 1
              ? 'Your wallet signs the trades together, in as few signatures as it allows (one for most plans); each batch lands whole or not at all. Sells come first so they fund the buys.'
              : 'Each trade gets a fresh price and waits for your signature. Sells run first so they fund the buys.'}{' '}
            Up to 1% slippage per trade. {feeSentence(plan.legs, fee.bps)}
          </p>
          <button type="button" className={styles.runner__primary} onClick={start} disabled={execution.running || batch === null}>
            {execution.running ? <Spinner size={16} label="Trading" /> : null}
            {execution.running ? 'Trading…' : signLabel(plan.legs.length, batch)}
          </button>
        </div>
      )}
    </section>
  )
}
