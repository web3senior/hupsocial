'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { SparkleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { BASKET_LIMITS, STOCK_ISSUERS, STOCK_THEMES } from '@/config/stocks'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import ChainTag from '@/components/stocks/ChainTag'
import OptionPicker from '@/components/ui/OptionPicker'
import styles from './BriefForm.module.scss'

const CADENCE_OPTIONS = [
  { value: 'daily', label: 'Daily', note: 'Checked every day' },
  { value: 'weekly', label: 'Weekly', note: 'Checked once a week' },
  { value: 'monthly', label: 'Monthly', note: 'Checked once a month' },
]

// Tapping one fills the sentence: a start, not a menu
const EXAMPLES = ['AI and the chips behind it', 'Space companies', 'Robots, nothing too risky', 'Clean energy for the long term', 'Big Tech, but no Tesla', 'Crypto companies']

const AMOUNTS = [50, 100, 250]

/**
 * The brief: one sentence and an amount. The AI reads the sentence into themes, stocks and limits
 * (lib/stocks/research.js interpretBrief); "More options" lets anyone set those by hand, and a
 * field set there is sent as set, so the AI leaves it alone. Submitting runs the research (about
 * a minute) and opens the proposal it produced, with the amount ready to approve.
 */
export default function BriefForm({ session, onCancel, seed = null, framed = true, onBusyChange }) {
  const router = useRouter()
  // An idea tapped on the page arrives as text; a stock page's link names a stock
  const [interests, setInterests] = useState(seed?.text ?? (seed?.include ? `Include ${seed.include}` : ''))
  const [amount, setAmount] = useState('100')
  // A stock page's "Build a basket with $NVDA" arrives as a seed: that stock named, its issuer picked
  const [issuer, setIssuer] = useState(STOCK_ISSUERS[seed?.issuer] ? seed.issuer : 'coinbase')
  const [themes, setThemes] = useState([])
  const [include, setInclude] = useState(seed?.include ?? '')
  const [exclude, setExclude] = useState('')
  const [capPercent, setCapPercent] = useState(BASKET_LIMITS.defaultCapBps / 100)
  const [cashPercent, setCashPercent] = useState(BASKET_LIMITS.defaultCashBps / 100)
  const [maxHoldings, setMaxHoldings] = useState(6)
  const [cadence, setCadence] = useState('weekly')
  // The fields the owner set by hand: the AI fills only the others
  const [touched, setTouched] = useState(() => new Set(seed?.include ? ['include'] : []))
  const [busy, setBusyState] = useState(false)
  const setBusy = (value) => {
    setBusyState(value)
    onBusyChange?.(value)
  }
  const [problem, setProblem] = useState(null)

  // An emptied list or a cleared choice goes back to the AI, as if never touched
  const touch = (field, setter) => (value) => {
    const empty = Array.isArray(value) ? value.length === 0 : typeof value === 'string' && value.trim() === ''
    setTouched((current) => {
      const next = new Set(current)
      if (empty) next.delete(field)
      else next.add(field)
      return next
    })
    setter(value)
  }

  const untouch = (field) =>
    setTouched((current) => {
      const next = new Set(current)
      next.delete(field)
      return next
    })

  // A slider's value once set by hand, with a way back to Auto; "Auto" while the AI chooses
  const sliderValue = (field, label) =>
    touched.has(field) ? (
      <span className={styles.brief__set}>
        <output>{label}</output>
        <button type="button" className={styles.brief__auto} onClick={() => untouch(field)}>
          Auto
        </button>
      </span>
    ) : (
      <output>Auto</output>
    )

  const toggleTheme = (id) =>
    touch('themes', setThemes)(themes.includes(id) ? themes.filter((item) => item !== id) : themes.length >= 6 ? themes : [...themes, id])

  const ready = interests.trim().length > 0 || (touched.has('themes') && themes.length > 0) || include.trim().length > 0

  const submit = async (event) => {
    event.preventDefault()
    setProblem(null)
    if (!ready) {
      setProblem({ message: 'Say what you’re into, or tap an example.', unmet: [] })
      return
    }
    const token = session.session || (await session.signIn().catch(() => null))
    if (!token) return
    setBusy(true)
    const brief = {
      issuer,
      interests,
      amountUsd: Number(amount) || 0,
      set: [...touched],
      ...(touched.has('themes') && { themes }),
      ...(touched.has('include') && { include }),
      ...(touched.has('exclude') && { exclude }),
      ...(touched.has('capBps') && { capBps: capPercent * 100 }),
      ...(touched.has('cashBps') && { cashBps: cashPercent * 100 }),
      ...(touched.has('maxHoldings') && { maxHoldings }),
      cadence,
    }
    try {
      const { basket } = await stocksRequest('/api/v1/stocks/baskets', token, { method: 'POST', body: JSON.stringify({ brief }) })
      router.push(`/stocks/${basket.id}`)
    } catch (error) {
      setProblem({ message: error.message, unmet: error.unmet ?? [] })
      if (!error.unmet?.length) toast(error.message, 'error')
      setBusy(false)
    }
  }

  return (
    <form className={clsx(styles.brief, !framed && styles['brief--bare'])} onSubmit={submit} aria-busy={busy}>
      <label className={styles.brief__field}>
        <span className={styles.brief__question}>What are you into?</span>
        <textarea
          className={clsx(styles.brief__textarea, styles['brief__textarea--main'])}
          rows={2}
          maxLength={BASKET_LIMITS.maxBriefChars}
          value={interests}
          onChange={(event) => setInterests(event.target.value)}
          placeholder="AI and the chips behind it. Nothing too risky."
          disabled={busy}
        />
      </label>
      <div className={styles.brief__chips} aria-label="Examples">
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            className={clsx(styles.brief__chip, interests === example && styles['brief__chip--on'])}
            onClick={() => setInterests(example)}
            disabled={busy}
          >
            {example}
          </button>
        ))}
      </div>

      <div className={styles.brief__field}>
        <span className={styles.brief__question} id="brief-amount">
          How much?
        </span>
        <div className={styles.brief__amounts} role="group" aria-labelledby="brief-amount">
          {AMOUNTS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={Number(amount) === value}
              className={clsx(styles.brief__chip, Number(amount) === value && styles['brief__chip--on'])}
              onClick={() => setAmount(String(value))}
              disabled={busy}
            >
              ${value}
            </button>
          ))}
          <span className={styles.brief__money}>
            <span aria-hidden="true">$</span>
            <input
              className={styles.brief__input}
              inputMode="decimal"
              aria-label="Other amount in dollars"
              value={amount}
              onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ''))}
              disabled={busy}
            />
          </span>
        </div>
        <span className={styles.brief__help}>
          In {STOCK_ISSUERS[issuer].cash.symbol} on {STOCK_ISSUERS[issuer].chainName}. Nothing is spent until you approve the trades.
        </span>
      </div>

      <details className={styles.brief__more}>
        <summary>More options</summary>
        <p className={styles.brief__help}>Hup sets all of these from your words. Change one and Hup keeps it as you set it.</p>

        <fieldset className={styles.brief__group}>
          <legend className={styles.brief__legend}>Which stocks</legend>
          <div className={styles.brief__issuers} role="radiogroup" aria-label="Issuer">
            {Object.values(STOCK_ISSUERS).map((item) => (
              <button
                key={item.key}
                type="button"
                role="radio"
                aria-checked={issuer === item.key}
                className={clsx(styles.brief__issuer, issuer === item.key && styles['brief__issuer--active'])}
                onClick={() => setIssuer(item.key)}
              >
                <ChainTag issuer={item.key} showChain size="md" />
                <span>Cash in {item.cash.symbol}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className={styles.brief__group}>
          <legend className={styles.brief__legend}>Themes</legend>
          <div className={styles.brief__chips}>
            {STOCK_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                aria-pressed={themes.includes(theme.id)}
                className={clsx(styles.brief__chip, themes.includes(theme.id) && styles['brief__chip--on'])}
                onClick={() => toggleTheme(theme.id)}
              >
                {theme.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className={styles.brief__row}>
          <label className={styles.brief__field}>
            <span className={styles.brief__label}>Must include</span>
            <input className={styles.brief__input} value={include} onChange={(event) => touch('include', setInclude)(event.target.value)} placeholder="NVDA, ISRG" />
          </label>
          <label className={styles.brief__field}>
            <span className={styles.brief__label}>Never include</span>
            <input className={styles.brief__input} value={exclude} onChange={(event) => touch('exclude', setExclude)(event.target.value)} placeholder="TSLA" />
          </label>
        </div>

        <div className={styles.brief__row}>
          <label className={styles.brief__field}>
            <span className={styles.brief__label}>
              Max per company {sliderValue('capBps', `${capPercent}%`)}
            </span>
            <input
              type="range"
              min={BASKET_LIMITS.minCapBps / 100}
              max={BASKET_LIMITS.maxCapBps / 100}
              step={5}
              value={capPercent}
              onChange={(event) => touch('capBps', setCapPercent)(Number(event.target.value))}
            />
            <span className={styles.brief__help}>No single stock grows past this.</span>
          </label>
          <label className={styles.brief__field}>
            <span className={styles.brief__label}>
              Keep in cash {sliderValue('cashBps', `${cashPercent}%`)}
            </span>
            <input
              type="range"
              min={0}
              max={BASKET_LIMITS.maxCashBps / 100}
              step={5}
              value={cashPercent}
              onChange={(event) => touch('cashBps', setCashPercent)(Number(event.target.value))}
            />
            <span className={styles.brief__help}>Kept in the stablecoin, never invested.</span>
          </label>
        </div>

        <div className={styles.brief__row}>
          <label className={styles.brief__field}>
            <span className={styles.brief__label}>
              Max stocks {sliderValue('maxHoldings', maxHoldings)}
            </span>
            <input
              type="range"
              min={BASKET_LIMITS.minHoldings}
              max={BASKET_LIMITS.maxHoldings}
              step={1}
              value={maxHoldings}
              onChange={(event) => touch('maxHoldings', setMaxHoldings)(Number(event.target.value))}
            />
          </label>
          <div className={styles.brief__field}>
            <span className={styles.brief__label}>Check for drift</span>
            <OptionPicker value={cadence} onChange={setCadence} options={CADENCE_OPTIONS} ariaLabel="Check for drift" triggerClassName={styles.brief__input} />
            <span className={styles.brief__help}>How often the agent compares your holdings with their targets.</span>
          </div>
        </div>
      </details>

      {problem && (
        <div className={styles.brief__problem} role="alert">
          <WarningCircleIcon size={18} aria-hidden="true" />
          <div>
            <p>{problem.message}</p>
            {problem.unmet?.length > 0 && (
              <ul>
                {problem.unmet.map((item) => (
                  <li key={`${item.kind}-${item.value}`}>{item.reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className={styles.brief__actions}>
        {onCancel && (
          <button type="button" className={styles.brief__secondary} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className={styles.brief__primary} disabled={busy}>
          {busy ? <Spinner size={16} label="Researching" /> : <SparkleIcon size={16} weight="fill" aria-hidden="true" />}
          {busy ? 'Building your basket…' : session.session ? 'Build my basket' : 'Sign in and build'}
        </button>
      </div>
      {busy && <p className={styles.brief__hint}>Reading what you wrote and the latest headlines for each stock. This takes about a minute.</p>}
    </form>
  )
}
