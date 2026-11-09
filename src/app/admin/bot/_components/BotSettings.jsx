'use client'

import clsx from 'clsx'
import { CheckCircleIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import SegmentedControl from '@/components/ui/SegmentedControl'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatUsd } from '@/lib/launchpad/format'
import styles from './BotPanel.module.scss'

const STRATEGIES = [
  { value: 'bridge', label: 'Bridge' },
  { value: 'stock', label: 'Hold stock' },
]

const STRATEGY_TEXT = {
  bridge:
    'Buys where a coin is cheap, sends it over Chainlink CCIP to the bot’s own address on the dear chain, waits for it to land and sells it there. Holds nothing between trades. Hup coins only.',
  stock:
    'Keeps a stock of each token on every chain and trades both legs at once: buy on the cheap chain, sell from stock on the dear one. Faster, but needs a first stock, and works with any token.',
}

const SPEEDS = [
  { value: 'fast', label: 'Fast only', hint: 'Waits a set number of blocks, a few minutes' },
  { value: 'any', label: 'Fast, else finality', hint: 'Falls back to finality, up to about 25 minutes' },
]

const TRADING = [
  { key: 'maxTradeEth', label: 'Largest trade', unit: 'ETH', hint: 'The most ETH one buy can spend.' },
  { key: 'minProfitEth', label: 'Minimum profit', unit: 'ETH', hint: 'A trade goes only when its net, after both pool fees, gas, slippage and any CCIP fee, beats this.' },
  {
    key: 'minGapBps',
    label: 'Minimum gap',
    unit: 'bps',
    hint: 'Two 1% pool fees mean a gap under about 2% (200 bps) cannot pay. A bridge trade also pays the CCIP fee and waits minutes, so give it more room.',
  },
  { key: 'slippagePercent', label: 'Slippage', unit: '%', hint: 'How far a fill may fall short of its quote before it reverts.' },
  { key: 'intervalS', label: 'Check every', unit: 's', hint: 'Seconds between scans of every token.' },
]

const BRIDGE = [
  {
    key: 'holdMinutes',
    label: 'Wait after landing',
    unit: 'min',
    hint: 'If the price moved while the coins were in flight, wait up to this long for the sale to clear the minimum profit, then sell anyway. 0 sells on arrival.',
  },
  { key: 'maxCcipFeeEth', label: 'CCIP fee cap', unit: 'ETH', hint: 'A trade whose CCIP fee is above this is refused.' },
]

const SAFETY = [
  { key: 'reserveEth', label: 'Gas reserve', unit: 'ETH', hint: 'Left on each chain for gas, never spent on buys.' },
  { key: 'dailyEth', label: 'Daily limit', unit: 'ETH', hint: 'ETH spent on buys in this run before the bot stops.' },
  { key: 'maxLossEth', label: 'Loss limit', unit: 'ETH', hint: 'The bot stops when its result falls below minus this.' },
]

function Fields({ fields, settings, usd, onChange }) {
  return (
    <div className={styles.grid}>
      {fields.map(({ key, label, unit, hint }) => (
        <label key={key} className={styles.field}>
          <span className={styles.label}>
            {label} <InfoHint label={label}>{hint}</InfoHint>
          </span>
          <span className={styles.input}>
            <input value={settings[key] ?? ''} inputMode="decimal" onChange={(e) => onChange({ [key]: e.target.value.replace(/[^\d.]/g, '') })} />
            <em>{unit}</em>
          </span>
          {unit === 'ETH' && (
            <span className={styles.field__usd}>
              {settings[key] === '' || !Number.isFinite(Number(settings[key])) ? '—' : usd ? `≈ ${formatUsd(Number(settings[key]) * usd)}` : ' '}
            </span>
          )}
        </label>
      ))}
    </div>
  )
}

/** How the bot trades: its strategy, chains, sizes and limits. */
export default function BotSettings({ settings, chains, usd, onChange }) {
  const toggle = (key) => onChange({ chains: chains.includes(key) ? chains.filter((item) => item !== key) : [...chains, key] })
  const bridge = settings.strategy === 'bridge'
  return (
    <div className={styles.form}>
      <div className={styles.field}>
        <span className={styles.label}>Strategy</span>
        <SegmentedControl options={STRATEGIES} value={settings.strategy} onChange={(strategy) => onChange({ strategy })} label="Strategy" fullWidth />
        <p className={styles.note}>{STRATEGY_TEXT[settings.strategy]}</p>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>
          Chains to trade{' '}
          <InfoHint label="chains to trade">The bot buys on the cheapest of these and sells on the dearest. A trade needs two sides, so keep two or more on.</InfoHint>
        </span>
        <div className={styles.pick}>
          {LAUNCH_CHAIN_KEYS.map((key) => (
            <button key={key} type="button" className={styles.pick__chip} aria-pressed={chains.includes(key)} onClick={() => toggle(key)}>
              <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={18} height={18} />
              {LAUNCH_CHAINS[key].name}
              {chains.includes(key) && <CheckCircleIcon size={16} weight="fill" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {chains.length < 2 && <p className={clsx(styles.note, styles['note--warn'])}>Pick at least two chains: one to buy on, one to sell on.</p>}
      </div>

      {bridge && (
        <fieldset className={styles.group}>
          <legend>Bridge</legend>
          <div className={styles.speeds} role="radiogroup" aria-label="Bridge speed">
            {SPEEDS.map((speed) => (
              <button
                key={speed.value}
                type="button"
                role="radio"
                aria-checked={settings.bridgeSpeed === speed.value}
                className={styles.speed}
                onClick={() => onChange({ bridgeSpeed: speed.value })}
              >
                <strong>{speed.label}</strong>
                <span>{speed.hint}</span>
              </button>
            ))}
          </div>
          <Fields fields={BRIDGE} settings={settings} usd={usd} onChange={onChange} />
        </fieldset>
      )}

      <fieldset className={styles.group}>
        <legend>Trading</legend>
        <Fields fields={TRADING} settings={settings} usd={usd} onChange={onChange} />
      </fieldset>

      <fieldset className={styles.group}>
        <legend>Safety</legend>
        <Fields fields={SAFETY} settings={settings} usd={usd} onChange={onChange} />
      </fieldset>

      <div className={styles.toggle}>
        <span>
          <strong>Paper mode</strong>
          <span>Find trades and show what they would make, without sending anything</span>
        </span>
        <ToggleSwitch checked={Boolean(settings.paper)} aria-label="Paper mode" onChange={(e) => onChange({ paper: e.target.checked })} />
      </div>
      <p className={styles.note}>USD estimates use Coinbase’s ETH spot price. Testnet ETH has no dollar value.</p>
    </div>
  )
}
