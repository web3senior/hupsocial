'use client'

import { useId, useRef, useState } from 'react'
import clsx from 'clsx'
import useSWR, { useSWRConfig } from 'swr'
import { CaretDownIcon, CheckCircleIcon, WarningIcon } from '@phosphor-icons/react'
import { useClientMounted } from '@/hooks/useClientMount'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { DEFAULT_SETTINGS, ethText, readBotBalances, selectedChains, tradableTargets } from '@/lib/launchpad/botEngine'
import { forgetVault, readVault } from '@/lib/launchpad/botVault'
import BotSettings from './BotSettings'
import { ActivityLog, ControlDeck, MarketBoard, TradePipeline } from './Dashboard'
import TokenList from './TokenList'
import useBotRunner from './useBotRunner'
import { CreateWallet, Fund, UnlockWallet, WalletBadge } from './WalletSetup'
import styles from './BotPanel.module.scss'

const SETTINGS_KEY = 'hup:coins-bot-settings'

const readSettings = () => {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') }
  } catch {
    return DEFAULT_SETTINGS
  }
}

const count = new Intl.NumberFormat()

/** A setup step: a numbered card that folds to one line, with a summary, once it is out of the way. */
function Step({ number, title, done, summary, aside, collapseOnDone = false, defaultOpen, children }) {
  const [open, setOpen] = useState(defaultOpen ?? !done)
  const bodyId = useId()
  // Folds the moment it becomes done, adjusted while rendering rather than in an effect
  const [wasDone, setWasDone] = useState(done)
  if (done !== wasDone) {
    setWasDone(done)
    if (collapseOnDone && done) setOpen(false)
  }
  return (
    <section className={clsx(styles.step, open && styles['step--open'])}>
      <header className={styles.step__head}>
        <h2 className={styles.step__title}>
          <button type="button" className={styles.step__toggle} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((on) => !on)}>
            <span className={clsx(styles.step__number, done && styles['step__number--done'])}>
              {done ? <CheckCircleIcon size={18} weight="fill" aria-label="Done" /> : number}
            </span>
            <span className={styles.step__name}>
              {title}
              {!open && summary && <span className={styles.step__summary}>{summary}</span>}
            </span>
            <CaretDownIcon size={16} className={styles.step__caret} aria-hidden="true" />
          </button>
        </h2>
        {aside}
      </header>
      {open && (
        <div id={bodyId} className={styles.step__body}>
          {children}
        </div>
      )}
    </section>
  )
}

export default function BotPanel() {
  const mounted = useClientMounted()
  return mounted ? <Bot /> : <div className={`${styles.placeholder} shimmer`} />
}

function Bot() {
  const [vault, setVault] = useState(readVault)
  // The plain key lives here only, in memory, while the wallet is unlocked
  const keyRef = useRef(null)
  const [unlocked, setUnlocked] = useState(false)
  const [settings, setSettings] = useState(readSettings)
  const chains = selectedChains(settings)
  const tokens = settings.tokens ?? []
  const targets = tradableTargets(tokens, chains)

  const updateSettings = (patch) =>
    setSettings((current) => {
      const next = { ...current, ...patch }
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      } catch {
        /* the settings just do not stick */
      }
      return next
    })
  const addToken = (entry) => updateSettings({ tokens: [...tokens, entry] })
  const removeToken = (id) => updateSettings({ tokens: tokens.filter((entry) => entry.id !== id) })

  const lock = () => {
    keyRef.current = null
    setUnlocked(false)
  }

  const { data: price, error: priceError } = useSWR('/api/v1/launchpad/eth-price', fetchData, { refreshInterval: 60_000 })
  const usd = priceError ? null : (price?.usd ?? null)
  const { data: balances, mutate: refreshBalances } = useSWR(vault ? ['bot-eth', vault.address] : null, () => readBotBalances(vault.address), {
    refreshInterval: 15_000,
  })
  const funded = Boolean(balances && chains.every((key) => balances[key]?.eth > 0n))
  // After a buy, a trade or a sale: the ETH and every token's stock
  const { mutate } = useSWRConfig()
  const refreshAll = () => {
    refreshBalances()
    mutate((key) => Array.isArray(key) && key[0] === 'bot-stock')
  }

  const runner = useBotRunner({ vault, keyRef, unlocked, settings, tokens, targets, usd, onTraded: refreshAll })

  const walletBody = !vault ? (
    <CreateWallet
      onSaved={(next) => {
        setVault(readVault())
        keyRef.current = next.privateKey
        setUnlocked(true)
      }}
    />
  ) : !unlocked ? (
    <UnlockWallet
      onUnlocked={(privateKey) => {
        keyRef.current = privateKey
        setUnlocked(true)
      }}
      onForget={() => {
        forgetVault()
        lock()
        setVault(null)
      }}
    />
  ) : (
    <p className={styles.note}>Unlocked for this tab. Closing or reloading it locks the wallet again.</p>
  )

  const warning = (
    <p className={styles.warning}>
      <WarningIcon size={18} weight="fill" aria-hidden="true" />
      <span>
        Testnet only, and a test of the idea, not a promise of income. A bridge trade spends minutes in flight while the price can move; the
        hold-stock legs are not atomic either. Use a wallet for the bot alone, funded with no more than you are ready to lose.
      </span>
    </p>
  )

  // No wallet yet: setup is all there is
  if (!vault) {
    return (
      <div className={clsx(styles.panel, styles['panel--intro'])}>
        {warning}
        <Step number={1} title="Create the bot wallet" done={false}>
          {walletBody}
        </Step>
      </div>
    )
  }

  const startHint =
    chains.length < 2
      ? 'Pick two chains or more in Settings'
      : !targets.length
        ? 'Add a token in Setup to start'
        : !settings.paper && !unlocked
          ? 'Unlock the wallet to run live, or turn on paper mode'
          : `Ready: ${targets.map((target) => `$${target.symbol}`).join(', ')} across ${chains.map((key) => LAUNCH_CHAINS[key].shortName).join(', ')}`
  const canStart = chains.length >= 2 && targets.length > 0 && (settings.paper || unlocked)

  return (
    <div className={styles.panel}>
      {warning}
      {/* On a narrow screen setup comes first until the bot can start, then the run side does */}
      <div className={clsx(styles.layout, !canStart && styles['layout--setup-first'])}>
        <div className={styles.layout__main}>
          <ControlDeck runner={runner} settings={settings} chains={chains} balances={balances} usd={usd} canStart={canStart} startHint={startHint} unlocked={unlocked} />
          <TradePipeline runner={runner} settings={settings} usd={usd} unlocked={unlocked} />
          <MarketBoard runner={runner} targets={targets} chains={chains} usd={usd} />
          <ActivityLog runner={runner} />
        </div>

        <aside className={styles.layout__setup} aria-label="Setup">
          <h2 className={styles.layout__heading}>Setup</h2>
          <Step
            number={1}
            title="Bot wallet"
            done={unlocked}
            collapseOnDone
            summary={unlocked ? 'Unlocked' : 'Locked'}
            aside={<WalletBadge vault={vault} unlocked={unlocked} onLock={lock} />}
          >
            {walletBody}
          </Step>
          <Step
            number={2}
            title="Fund it"
            done={funded}
            summary={balances ? chains.map((key) => `${LAUNCH_CHAINS[key].shortName} ${ethText(balances[key]?.eth ?? 0n)}`).join(' · ') : null}
          >
            <Fund vault={vault} balances={balances} settings={settings} />
          </Step>
          <Step number={3} title="Tokens" done={targets.length > 0} summary={`${count.format(tokens.length)} added`}>
            <TokenList
              tokens={tokens}
              chains={chains}
              address={vault.address}
              onAdd={addToken}
              onRemove={removeToken}
              keyRef={keyRef}
              unlocked={unlocked}
              settings={settings}
              onSettings={updateSettings}
              onDone={refreshAll}
            />
          </Step>
          <Step
            number={4}
            title="Settings"
            done={!settings.paper}
            defaultOpen={false}
            summary={`${settings.strategy === 'bridge' ? 'Bridge' : 'Hold stock'} · ${settings.paper ? 'paper' : 'live'} · ${chains.length} chains`}
          >
            <BotSettings settings={settings} chains={chains} usd={usd} onChange={updateSettings} />
          </Step>
        </aside>
      </div>
    </div>
  )
}
