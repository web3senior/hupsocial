'use client'

import { useState } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import { getAddress, isAddress } from 'viem'
import { PlusIcon, XIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import InfoHint from '@/components/ui/InfoHint'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { COIN_POOL, POOL_PRESETS, readBotBalances, seedTarget, toTarget, validateToken } from '@/lib/launchpad/botEngine'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { formatAmount, formatUsd, shortAddress } from '@/lib/launchpad/format'
import styles from './BotPanel.module.scss'

/** Whether an address is a Hup coin: then its pool is the launch pool, and its trades go on Hup's record. */
async function findHupCoin(address) {
  const response = await fetch(`/api/v1/launchpad/${address}`).catch(() => null)
  if (!response?.ok) return null
  const body = await response.json().catch(() => null)
  return body?.success ? body.data : null
}

/**
 * The tokens the bot trades, added by contract address. A Hup coin is recognised and takes
 * the coin's launch pool; any other token is described by its pool on each chosen chain. Every one is
 * checked onchain before it is kept.
 */
export default function TokenList({ tokens, chains, address, onAdd, onRemove, keyRef, unlocked, settings, onSettings, onDone }) {
  const [busy, setBusy] = useState(null)
  const { data: price, error: priceError } = useSWR('/api/v1/launchpad/eth-price', fetchData, { refreshInterval: 60_000 })
  const usd = priceError ? null : (price?.usd ?? null)
  // What each Buy button spends, in ETH or in dollars; dollars turn into ETH at the price of the moment
  const unit = settings.seedUnit ?? 'eth'
  const amount = settings.seedAmount ?? settings.maxTradeEth
  const seedEth = unit === 'usd' ? (usd ? Number(amount) / usd : null) : Number(amount)
  const switchUnit = (next) => {
    if (next === unit) return
    // Keep the same value across the switch when the price is known
    const value = Number(amount)
    const converted = usd && Number.isFinite(value) && value > 0 ? (next === 'usd' ? (value * usd).toFixed(2) : String(Number((value / usd).toPrecision(4)))) : amount
    onSettings({ seedUnit: next, seedAmount: converted })
  }

  const seed = async (entry, key) => {
    if (!(seedEth > 0)) return toast(unit === 'usd' && !usd ? 'The ETH price is unavailable: enter the amount in ETH' : 'Enter how much each buy spends', 'error')
    setBusy(`${entry.id}:${key}`)
    try {
      await seedTarget(keyRef.current, toTarget(entry), key, seedEth.toFixed(18), settings)
      toast(`Bought ${entry.symbol} on ${LAUNCH_CHAINS[key].name}`, 'success')
      onDone()
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const bridge = settings.strategy === 'bridge'

  return (
    <div className={styles.fund}>
      {bridge ? (
        <div className={styles.note}>
          Add each Hup coin by its contract address.{' '}
          <InfoHint label="how the bridge strategy trades">
            The bot needs no stock: each trade buys on the cheap chain, sends the coins over Chainlink CCIP to the bot&rsquo;s own address on the
            dear chain and sells them there once they land. Only Hup coins cross CCIP; any other token trades in the Hold stock strategy.
          </InfoHint>
        </div>
      ) : (
        <div className={styles.note}>
          Add each token you want the bot to trade by its contract address.{' '}
          <InfoHint label="why the bot needs a first stock">
            Two chains cannot share one transaction, so the bot cannot buy and sell in a single step. Instead it keeps a small stock on every chosen
            chain and, in each round, buys on the cheap chain while it sells the same amount from its stock on the dear one, both at once. Its coin
            count stays level and only its ETH changes. The stock belongs to the bot&rsquo;s own wallet, not the one you connect to the site: each Buy
            button spends up to the amount below from the bot&rsquo;s ETH, above its gas reserve.
          </InfoHint>
        </div>
      )}

      {!bridge && (
        <div className={clsx(styles.field, styles.spend)}>
          <span className={styles.label}>
            <label htmlFor="bot-seed-amount">Each buy spends</label>{' '}
            <InfoHint label="each buy spends">
              In ETH, or in dollars at Coinbase&rsquo;s ETH spot price when you press Buy. The bot spends less when its wallet holds less above the gas
              reserve, and says so when it cannot buy at all.
            </InfoHint>
          </span>
          <span className={styles.spend__row}>
            <span className={styles.input}>
              <input id="bot-seed-amount" value={amount} inputMode="decimal" onChange={(e) => onSettings({ seedAmount: e.target.value.replace(/[^\d.]/g, '') })} />
              <em>{unit === 'usd' ? 'USD' : 'ETH'}</em>
            </span>
            <span className={styles.presets} role="group" aria-label="Unit">
              {[
                ['eth', 'ETH'],
                ['usd', '$'],
              ].map(([value, label]) => (
                <button key={value} type="button" className={styles.pick__chip} aria-pressed={unit === value} onClick={() => switchUnit(value)}>
                  {label}
                </button>
              ))}
            </span>
          </span>
          <span className={styles.field__usd}>
            {!(Number(amount) > 0)
              ? '—'
              : unit === 'usd'
                ? usd
                  ? `≈ ${Number(seedEth.toPrecision(4))} ETH`
                  : priceError ? 'ETH price unavailable' : 'Loading the ETH price…'
                : usd ? `≈ ${formatUsd(seedEth * usd)}` : ''}
          </span>
        </div>
      )}

      {tokens.length > 0 ? (
        <ul className={styles.coins}>
          {tokens.map((entry) => (
            <TokenRow
              key={entry.id}
              entry={entry}
              chains={chains}
              address={address}
              bridge={bridge}
              busy={busy}
              disabled={!unlocked || Boolean(busy)}
              onSeed={seed}
              onRemove={onRemove}
            />
          ))}
        </ul>
      ) : (
        <EmptyState size="sm">No tokens yet. Add one below.</EmptyState>
      )}
      {tokens.length > 0 && !unlocked && !bridge && <p className={styles.note}>Unlock the wallet to buy.</p>}

      <AddToken chains={chains} known={tokens} onAdd={onAdd} />
    </div>
  )
}

/**
 * One token: what the bot's own wallet holds of it on each chosen chain, and, holding stock, a buy for
 * each. Bridging, a balance is a leftover from an interrupted trade, for "Sell all" to clear.
 */
function TokenRow({ entry, chains, address, bridge, busy, disabled, onSeed, onRemove }) {
  const onChosen = chains.filter((key) => entry.chains[key])
  const unbridgeable = bridge && entry.source !== 'coin'
  const { data: stock } = useSWR(address ? ['bot-stock', address, entry.id] : null, () => readBotBalances(address, toTarget(entry)), { refreshInterval: 30_000 })
  return (
    <li>
      <span className={styles.token}>
        <strong>${entry.symbol}</strong>
        <em className={clsx(styles.tag, entry.source === 'coin' && styles['tag--coin'])}>{entry.source === 'coin' ? 'Hup coin' : 'Custom'}</em>
        <code title={Object.values(entry.chains)[0].token}>{shortAddress(Object.values(entry.chains)[0].token)}</code>
      </span>
      {unbridgeable ? (
        <span className={clsx(styles.note, styles['note--warn'])}>Not bridgeable: trades only in Hold stock</span>
      ) : onChosen.length < 2 ? (
        <span className={styles.note}>Not on two chosen chains</span>
      ) : (
        onChosen.map((key) => (
          <span key={key} className={styles.stock}>
            <span
              className={clsx(
                styles.stock__amount,
                !bridge && stock?.[key]?.balance === 0n && styles['stock__amount--empty'],
                bridge && stock?.[key]?.balance > 0n && styles.leftover,
              )}
              title={`The bot wallet's ${entry.symbol} on ${LAUNCH_CHAINS[key].name}`}
            >
              <img src={LAUNCH_CHAINS[key].iconUrl} alt="" width={14} height={14} /> {LAUNCH_CHAINS[key].shortName}:{' '}
              {stock ? formatAmount(stock[key]?.balance ?? 0n, { decimals: entry.decimals ?? 18 }) : '…'}
            </span>
            {!bridge && (
              <button type="button" className={styles.secondary} disabled={disabled} onClick={() => onSeed(entry, key)}>
                {busy === `${entry.id}:${key}` ? <Spinner size={14} color="currentColor" label="Buying" /> : `Buy on ${LAUNCH_CHAINS[key].shortName}`}
              </button>
            )}
          </span>
        ))
      )}
      <button type="button" className={styles.eye} onClick={() => onRemove(entry.id)} aria-label={`Remove ${entry.symbol}`} title="Remove">
        <XIcon size={16} />
      </button>
    </li>
  )
}

const preset = POOL_PRESETS[0]

function AddToken({ chains, known, onAdd }) {
  const [address, setAddress] = useState('')
  const [perChain, setPerChain] = useState(false)
  const [addresses, setAddresses] = useState({})
  const [pool, setPool] = useState({ fee: String(preset.fee), tickSpacing: String(preset.tickSpacing), hooks: '' })
  const [checking, setChecking] = useState(false)

  const add = async (event) => {
    event.preventDefault()
    if (chains.length < 2) return toast('Choose two chains or more in Settings first', 'error')
    setChecking(true)
    try {
      const first = perChain ? addresses[chains[0]] : address
      if (!isAddress(first ?? '')) throw new Error('Paste a token contract address')
      // A Hup coin needs nothing else: one address, the coin's launch pool, on every chain it launched
      const coin = perChain ? null : await findHupCoin(getAddress(first))
      const draftChains = Object.fromEntries(
        chains.map((key) => {
          const token = perChain ? addresses[key] : first
          // A coin's pools name the factory that launched it as their hook
          return [key, coin ? { token, ...COIN_POOL, hooks: coin.factory ?? COIN_POOL.hooks } : { token, fee: pool.fee, tickSpacing: pool.tickSpacing, hooks: pool.hooks.trim() }]
        }),
      )
      const checked = await validateToken({ source: coin ? 'coin' : 'custom', chains: draftChains })
      // A coin's CCIP pool, for the bridge strategy's fast-move check
      const entry = coin?.ccipPool ? { ...checked, ccipPool: coin.ccipPool } : checked
      if (known.some((item) => item.id === entry.id)) throw new Error(`${entry.symbol} is already on the list`)
      onAdd(entry)
      toast(`Added ${entry.symbol}${coin ? ' (a Hup coin)' : ''}`, 'success')
      setAddress('')
      setAddresses({})
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setChecking(false)
    }
  }

  return (
    <form className={styles.add} onSubmit={add}>
      <h3 className={styles.subhead}>Add a token</h3>
      {perChain ? (
        <div className={styles.grid}>
          {chains.map((key) => (
            <label key={key} className={styles.field}>
              <span className={styles.label}>Address on {LAUNCH_CHAINS[key].name}</span>
              <input value={addresses[key] ?? ''} placeholder="0x…" spellCheck={false} onChange={(e) => setAddresses({ ...addresses, [key]: e.target.value.trim() })} />
            </label>
          ))}
        </div>
      ) : (
        <label className={styles.field}>
          <span className={styles.label}>Token contract address (the same on every chosen chain)</span>
          <input value={address} placeholder="0x…" spellCheck={false} onChange={(e) => setAddress(e.target.value.trim())} />
        </label>
      )}
      <label className={styles.check}>
        <input type="checkbox" checked={perChain} onChange={(e) => setPerChain(e.target.checked)} /> It has a different address on each chain
      </label>

      <details className={styles.advanced}>
        <summary>
          Pool settings{' '}
          <InfoHint label="pool settings">
            The Uniswap v4 pool the token trades in against native ETH, the same on every chain. A Hup coin needs none of this: it is recognised and
            uses the coin&rsquo;s own pool. Fee is in hundredths of a basis point (10000 is 1%).
          </InfoHint>
        </summary>
        <div className={styles.presets}>
          {POOL_PRESETS.map((item) => (
            <button
              key={item.label}
              type="button"
              className={styles.pick__chip}
              aria-pressed={pool.fee === String(item.fee) && pool.tickSpacing === String(item.tickSpacing)}
              onClick={() => setPool({ ...pool, fee: String(item.fee), tickSpacing: String(item.tickSpacing) })}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>
            <span className={styles.label}>Fee</span>
            <input value={pool.fee} inputMode="numeric" onChange={(e) => setPool({ ...pool, fee: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Tick spacing</span>
            <input value={pool.tickSpacing} inputMode="numeric" onChange={(e) => setPool({ ...pool, tickSpacing: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Hook (optional)</span>
            <input value={pool.hooks} placeholder="0x… or empty" spellCheck={false} onChange={(e) => setPool({ ...pool, hooks: e.target.value })} />
          </label>
        </div>
      </details>

      <button type="submit" className={styles.primary} disabled={checking || (perChain ? !chains.every((key) => addresses[key]) : !address)}>
        {checking ? (
          <Spinner size={16} color="currentColor" label="Checking the token" />
        ) : (
          <>
            <PlusIcon size={16} weight="bold" aria-hidden="true" /> Check and add
          </>
        )}
      </button>
    </form>
  )
}
