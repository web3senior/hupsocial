'use client'

import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { useConnection, useSwitchChain, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { createPublicClient, formatEther, getAddress, hexToString, isAddress, keccak256, parseEther, stringToHex, toBytes } from 'viem'
import { CONTRACTS, browserTransport, config } from '@/config/wagmi'
import updownAbi from '@/abis/HupUpDown.json'
import styles from '../page.module.scss'

const CHAIN_ID = 42
const ADMIN_ROLE = keccak256(toBytes('ADMIN_ROLE'))
const KEEPER_ROLE = keccak256(toBytes('KEEPER_ROLE'))
// The launch list: top coins by market cap without stablecoins, exchange tokens or delisted ones
const PRESET_COINS = ['BTC', 'ETH', 'BNB', 'XRP', 'SOL', 'TRX', 'HYPE', 'ZEC', 'DOGE', 'LINK']
// Up to a day a round length must divide a day, past that be whole days up to 30 (HupUpDown 2.0.0
// checks); these are the useful ones. Day and longer need a 2.0.0 contract, 1.0.0 rejects them.
const DURATIONS = [
  { value: '60', label: '1 minute' },
  { value: '300', label: '5 minutes' },
  { value: '900', label: '15 minutes' },
  { value: '3600', label: '1 hour' },
  { value: '86400', label: '1 day' },
  { value: '604800', label: '1 week (changes Thursday 00:00 UTC)' },
  { value: '2592000', label: '30 days (monthly)' },
]
const STORAGE_KEY = 'admin-updown-address'

const lyx = (wei) => `${Number(formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 4 })} LYX`
const capLabel = (wei) => (wei === 0n ? 'no cap' : lyx(wei))
const lengthLabel = (seconds) =>
  seconds % 86_400 === 0 ? `${seconds / 86_400}d` : seconds % 3600 === 0 ? `${seconds / 3600}h` : seconds % 60 === 0 ? `${seconds / 60}m` : `${seconds}s`
// LYX typed in a field -> wei, or null when it isn't a number
const toWei = (value) => {
  try {
    return value.trim() === '' ? null : parseEther(value.trim())
  } catch {
    return null
  }
}
const tickerValid = (ticker) => /^[A-Z0-9]{1,12}$/.test(ticker)

const readSavedAddress = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

/**
 * Up or Down: everything HupUpDown's admin and keeper wiring needs after deploy.html: who keeps the
 * prices, which coins have markets and their caps, the fee and timing settings, pausing, and
 * withdrawing fees. Reads straight from the contract on LUKSO; every write is signed by the
 * connected wallet, which must hold ADMIN_ROLE (DEFAULT_ADMIN_ROLE for keeper grants).
 */
export default function UpDownSection() {
  const { address: wallet, chain: walletChain } = useConnection()
  const switchChain = useSwitchChain({ config })
  const { mutateAsync: writeContractAsync } = useWriteContract()

  // The configured address, or one pasted straight after a deploy (before config is updated)
  const configured = CONTRACTS[`chain${CHAIN_ID}`]?.updown || ''
  const [addressInput, setAddressInput] = useState(configured)
  const [reading, setReading] = useState(null)
  const [txs, setTxs] = useState({})

  const [keeperInput, setKeeperInput] = useState('')
  const [keeperHasRole, setKeeperHasRole] = useState(null)
  const [settings, setSettings] = useState({ feePercent: '', postWindow: '', betLock: '' })
  const [withdrawTo, setWithdrawTo] = useState('')
  const [newMarkets, setNewMarkets] = useState({ picked: [], custom: '', duration: '300', minBet: '1', maxWallet: '1000', maxRound: '20000', maxMovePercent: '10' })
  const [limitDrafts, setLimitDrafts] = useState({})

  const contractAddress = isAddress(addressInput.trim()) ? getAddress(addressInput.trim()) : null
  const chain = config.chains.find((item) => item.id === CHAIN_ID)
  const explorerUrl = chain?.blockExplorers?.default?.url?.replace(/\/$/, '')

  // A pasted address survives a reload until config/contracts.js carries it
  useEffect(() => {
    if (configured) return
    const saved = readSavedAddress()
    if (saved) setAddressInput(saved)
  }, [configured])

  const read = useCallback(async () => {
    if (!contractAddress) return
    setReading((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const client = createPublicClient({ chain, transport: browserTransport(CHAIN_ID) })
      const call = (functionName, args = []) => client.readContract({ address: contractAddress, abi: updownAbi, functionName, args })
      const [feeBps, postWindow, betLock, accruedFees, paused, marketCount, balance] = await Promise.all([
        call('feeBps'),
        call('postWindow'),
        call('betLockSeconds'),
        call('accruedFees'),
        call('paused'),
        call('marketCount'),
        client.getBalance({ address: contractAddress }),
      ])
      const [isAdmin, isRoleAdmin] = wallet
        ? await Promise.all([call('hasRole', [ADMIN_ROLE, wallet]), call('hasRole', ['0x0000000000000000000000000000000000000000000000000000000000000000', wallet])])
        : [false, false]
      const markets = await Promise.all(
        Array.from({ length: Number(marketCount) }, async (_, i) => {
          const market = await call('getMarket', [BigInt(i + 1)])
          return { id: i + 1, ...market, symbol: hexToString(market.symbol, { size: 32 }), duration: Number(market.duration), maxMoveBps: Number(market.maxMoveBps) }
        })
      )
      const next = { loading: false, feeBps: Number(feeBps), postWindow: Number(postWindow), betLock: Number(betLock), accruedFees, paused, balance, markets, isAdmin, isRoleAdmin }
      setReading(next)
      setSettings({ feePercent: String(next.feeBps / 100), postWindow: String(next.postWindow), betLock: String(next.betLock) })
      setLimitDrafts(
        Object.fromEntries(
          markets.map((market) => [
            market.id,
            {
              minBet: formatEther(market.minBet),
              maxWallet: formatEther(market.maxWalletBet),
              maxRound: formatEther(market.maxRoundPool),
              maxMovePercent: String(market.maxMoveBps / 100),
            },
          ])
        )
      )
    } catch (err) {
      setReading({ loading: false, error: err.shortMessage || err.message || 'Could not read the contract — is this a HupUpDown on LUKSO?' })
    }
  }, [contractAddress, chain, wallet])

  useEffect(() => {
    // Reading the contract is syncing with an external system; the state lands from its promise
    read()
  }, [read])

  useEffect(() => {
    if (wallet) setWithdrawTo((prev) => prev || wallet)
  }, [wallet])

  /** Signs one call with the connected wallet, waits for it, then rereads the contract. */
  const send = async (key, functionName, args) => {
    setTxs((prev) => ({ ...prev, [key]: { loading: true } }))
    try {
      if (walletChain?.id !== CHAIN_ID) await switchChain.mutateAsync({ chainId: CHAIN_ID })
      const hash = await writeContractAsync({ address: contractAddress, abi: updownAbi, functionName, args, chainId: CHAIN_ID })
      const receipt = await waitForTransactionReceipt(config, { chainId: CHAIN_ID, hash })
      if (receipt.status !== 'success') throw new Error('Transaction reverted')
      setTxs((prev) => ({ ...prev, [key]: { hash } }))
      await read()
      return true
    } catch (err) {
      setTxs((prev) => ({ ...prev, [key]: { error: err.shortMessage || err.message || 'Transaction failed' } }))
      return false
    }
  }

  const checkKeeper = async () => {
    setKeeperHasRole(null)
    if (!contractAddress || !isAddress(keeperInput.trim())) return
    try {
      const client = createPublicClient({ chain, transport: browserTransport(CHAIN_ID) })
      const has = await client.readContract({ address: contractAddress, abi: updownAbi, functionName: 'hasRole', args: [KEEPER_ROLE, getAddress(keeperInput.trim())] })
      setKeeperHasRole(has)
    } catch {
      setKeeperHasRole(null)
    }
  }

  const addMarkets = async () => {
    const duration = BigInt(newMarkets.duration)
    const minBet = toWei(newMarkets.minBet)
    const maxWallet = toWei(newMarkets.maxWallet || '0')
    const maxRound = toWei(newMarkets.maxRound || '0')
    const maxMoveBps = BigInt(Math.round(Number(newMarkets.maxMovePercent) * 100))
    const tickers = [...newMarkets.picked, ...newMarkets.custom.split(/[\s,]+/).map((t) => t.trim().toUpperCase()).filter(Boolean)]
    // One transaction per coin, in order; stop at the first refusal so nothing is half-understood
    for (const ticker of [...new Set(tickers)]) {
      const ok = await send(`add-${ticker}`, 'addMarket', [stringToHex(ticker, { size: 32 }), duration, minBet, maxWallet, maxRound, maxMoveBps])
      if (!ok) return
      setNewMarkets((prev) => ({ ...prev, picked: prev.picked.filter((item) => item !== ticker) }))
    }
    setNewMarkets((prev) => ({ ...prev, custom: '' }))
  }

  // --- Small render helpers ---

  const link = (value, kind = 'address') =>
    explorerUrl ? (
      <a href={`${explorerUrl}/${kind}/${value}`} target="_blank" rel="noopener noreferrer">
        <code>{kind === 'tx' ? `${value.slice(0, 10)}…` : value}</code> ↗
      </a>
    ) : (
      <code>{value}</code>
    )

  const txNote = (key) => {
    const tx = txs[key]
    if (!tx) return null
    if (tx.loading) return <div className={styles['admin-contracts__validation']}>Confirming…</div>
    if (tx.error) return <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{tx.error}</div>
    return <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--success'])}>Done {link(tx.hash, 'tx')}</div>
  }

  const busy = Object.values(txs).some((tx) => tx.loading)
  const loaded = reading && !reading.loading && !reading.error
  const canAdmin = Boolean(loaded && reading.isAdmin)
  const button = (variant) => clsx(styles['admin-contracts__button'], styles[`admin-contracts__button--${variant}`])

  // Which preset coins already run at the chosen length
  const listedAtLength = new Set((reading?.markets || []).filter((market) => market.duration === Number(newMarkets.duration)).map((market) => market.symbol))
  // The launch list plus every coin already listed at any length (one added as a custom ticker, like
  // LYX, gets its chip too), so the same coin is one click away at another round length
  const coinChoices = [...new Set([...PRESET_COINS, ...(reading?.markets || []).map((market) => market.symbol)])]
  const customTickers = newMarkets.custom.split(/[\s,]+/).map((t) => t.trim().toUpperCase()).filter(Boolean)
  const newMarketCount = new Set([...newMarkets.picked, ...customTickers]).size
  const newMarketsValid =
    newMarketCount > 0 &&
    customTickers.every(tickerValid) &&
    toWei(newMarkets.minBet) !== null &&
    toWei(newMarkets.maxWallet || '0') !== null &&
    toWei(newMarkets.maxRound || '0') !== null &&
    Number(newMarkets.maxMovePercent) >= 0 &&
    Number(newMarkets.maxMovePercent) <= 100

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Up or Down</h2>
        <p className={styles['admin-contracts__subtitle']}>
          HupUpDown on LUKSO: coins called Up or Down every few minutes, staked in LYX. Deploy it from deploy.html, then grant the
          cidex keeper wallet its role and add the markets here. The keeper picks up new markets within a minute. Sign from a wallet
          with the admin role.
        </p>
      </header>

      <div className={styles['admin-contracts__grid']}>
        {/* --- Contract --- */}
        <div className={styles['admin-contracts__card']}>
          <div className={styles['admin-contracts__card-header']}>
            <h3 className={styles['admin-contracts__card-title']}>Contract</h3>
            <span className={clsx(styles['admin-contracts__badge'], loaded && !reading.paused && styles['admin-contracts__badge--override'])}>
              {!contractAddress ? 'NOT SET' : reading?.loading ? '…' : reading?.error ? 'UNREADABLE' : loaded ? (reading.paused ? 'PAUSED' : 'LIVE') : '…'}
            </span>
          </div>
          <div className={styles['admin-contracts__details']}>
            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="updown-address">
                HupUpDown address {configured ? '(from config)' : '(paste after deploying; then add it to config/contracts.js)'}
              </label>
              <input
                id="updown-address"
                className={styles['admin-contracts__input']}
                value={addressInput}
                spellCheck={false}
                placeholder="0x..."
                onChange={(event) => {
                  setAddressInput(event.target.value)
                  try {
                    window.localStorage.setItem(STORAGE_KEY, event.target.value.trim())
                  } catch {
                    // Only a convenience; the field still works
                  }
                }}
              />
            </div>
            {reading?.error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{reading.error}</div>}
            {loaded && (
              <>
                <div className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>Your wallet</span>
                  <span className={styles['admin-contracts__detail-value']}>
                    {!wallet ? 'not connected' : reading.isAdmin ? 'admin' : 'not an admin — writes will be refused'}
                    {wallet && reading.isRoleAdmin ? ' · can grant roles' : ''}
                  </span>
                </div>
                <div className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>Held</span>
                  <span className={styles['admin-contracts__detail-value']}>{lyx(reading.balance)} (stakes plus fees)</span>
                </div>
                <div className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>Fees accrued</span>
                  <span className={styles['admin-contracts__detail-value']}>{lyx(reading.accruedFees)}</span>
                </div>
                <div className={styles['admin-contracts__input-group']}>
                  <label className={styles['admin-contracts__detail-label']} htmlFor="updown-withdraw">
                    Withdraw fees to
                  </label>
                  <input id="updown-withdraw" className={styles['admin-contracts__input']} value={withdrawTo} spellCheck={false} placeholder="0x..." onChange={(event) => setWithdrawTo(event.target.value)} />
                </div>
                {txNote('withdraw')}
                {txNote('pause')}
                <div className={styles['admin-contracts__actions']}>
                  <button
                    type="button"
                    className={button('primary')}
                    disabled={!canAdmin || busy || reading.accruedFees === 0n || !isAddress(withdrawTo.trim())}
                    onClick={() => send('withdraw', 'withdrawFees', [getAddress(withdrawTo.trim())])}
                  >
                    Withdraw fees
                  </button>
                  <button type="button" className={button('secondary')} disabled={!canAdmin || busy} onClick={() => send('pause', reading.paused ? 'unpause' : 'pause', [])}>
                    {reading.paused ? 'Unpause betting' : 'Pause betting'}
                  </button>
                  <button type="button" className={button('secondary')} disabled={reading.loading} onClick={read}>
                    Refresh
                  </button>
                </div>
                <p className={styles['admin-contracts__hint']}>Pausing stops new bets only. Prices still post and claims still pay, so no stake is ever stuck.</p>
              </>
            )}
            {contractAddress && <div className={styles['admin-contracts__detail-value']}>{link(contractAddress)}</div>}
          </div>
        </div>

        {loaded && (
          <>
            {/* --- Keeper --- */}
            <div className={styles['admin-contracts__card']}>
              <div className={styles['admin-contracts__card-header']}>
                <h3 className={styles['admin-contracts__card-title']}>Price keeper</h3>
              </div>
              <div className={styles['admin-contracts__details']}>
                <p className={styles['admin-contracts__hint']}>
                  The wallet cidex&apos;s updown-keeper signs with (UPDOWN_KEEPER_KEY). Only it may post prices. Keep a few LYX in it for gas.
                </p>
                <div className={styles['admin-contracts__input-group']}>
                  <label className={styles['admin-contracts__detail-label']} htmlFor="updown-keeper">
                    Keeper address
                  </label>
                  <input
                    id="updown-keeper"
                    className={styles['admin-contracts__input']}
                    value={keeperInput}
                    spellCheck={false}
                    placeholder="0x..."
                    onChange={(event) => {
                      setKeeperInput(event.target.value)
                      setKeeperHasRole(null)
                    }}
                    onBlur={checkKeeper}
                  />
                </div>
                {keeperHasRole !== null && (
                  <div className={clsx(styles['admin-contracts__validation'], keeperHasRole && styles['admin-contracts__validation--success'])}>
                    {keeperHasRole ? 'This wallet is a keeper.' : 'This wallet is not a keeper.'}
                  </div>
                )}
                {txNote('keeper')}
                <div className={styles['admin-contracts__actions']}>
                  <button
                    type="button"
                    className={button('primary')}
                    disabled={!reading.isRoleAdmin || busy || !isAddress(keeperInput.trim()) || keeperHasRole === true}
                    onClick={async () => {
                      await send('keeper', 'grantRole', [KEEPER_ROLE, getAddress(keeperInput.trim())])
                      checkKeeper()
                    }}
                  >
                    Make keeper
                  </button>
                  <button
                    type="button"
                    className={button('secondary')}
                    disabled={!reading.isRoleAdmin || busy || !isAddress(keeperInput.trim()) || keeperHasRole === false}
                    onClick={async () => {
                      await send('keeper', 'revokeRole', [KEEPER_ROLE, getAddress(keeperInput.trim())])
                      checkKeeper()
                    }}
                  >
                    Remove keeper
                  </button>
                </div>
              </div>
            </div>

            {/* --- Settings --- */}
            <div className={styles['admin-contracts__card']}>
              <div className={styles['admin-contracts__card-header']}>
                <h3 className={styles['admin-contracts__card-title']}>Settings</h3>
              </div>
              <div className={styles['admin-contracts__details']}>
                {[
                  { key: 'feePercent', label: 'Fee, % of each settled pot (0 to 10)', fn: 'setFeeBps', toArg: (v) => BigInt(Math.round(Number(v) * 100)), valid: (v) => v !== '' && Number(v) >= 0 && Number(v) <= 10, current: String(reading.feeBps / 100), hint: 'New rounds take the fee in force at their first bet.' },
                  { key: 'postWindow', label: 'Post window, seconds (60 to 3600)', fn: 'setPostWindow', toArg: (v) => BigInt(v), valid: (v) => /^\d+$/.test(v) && Number(v) >= 60 && Number(v) <= 3600, current: String(reading.postWindow), hint: 'How late the keeper may post a price before those rounds refund.' },
                  { key: 'betLock', label: 'Betting closes, seconds before a round (0 to 60)', fn: 'setBetLockSeconds', toArg: (v) => BigInt(v), valid: (v) => /^\d+$/.test(v) && Number(v) <= 60, current: String(reading.betLock), hint: null },
                ].map((field) => (
                  <div key={field.key} className={styles['admin-contracts__input-group']}>
                    <label className={styles['admin-contracts__detail-label']} htmlFor={`updown-${field.key}`}>
                      {field.label}
                    </label>
                    <div className={styles['admin-contracts__field-row']}>
                      <input
                        id={`updown-${field.key}`}
                        className={styles['admin-contracts__input']}
                        inputMode="decimal"
                        value={settings[field.key]}
                        onChange={(event) => setSettings((prev) => ({ ...prev, [field.key]: event.target.value.replace(/[^0-9.]/g, '') }))}
                      />
                      <button
                        type="button"
                        className={button('primary')}
                        disabled={!canAdmin || busy || !field.valid(settings[field.key]) || settings[field.key] === field.current}
                        onClick={() => send(field.key, field.fn, [field.toArg(settings[field.key])])}
                      >
                        Save
                      </button>
                    </div>
                    {field.hint && <p className={styles['admin-contracts__hint']}>{field.hint}</p>}
                    {txNote(field.key)}
                  </div>
                ))}
              </div>
            </div>

            {/* --- Add markets --- */}
            <div className={styles['admin-contracts__card']}>
              <div className={styles['admin-contracts__card-header']}>
                <h3 className={styles['admin-contracts__card-title']}>Add markets</h3>
              </div>
              <div className={styles['admin-contracts__details']}>
                <div className={styles['admin-contracts__input-group']}>
                  <label className={styles['admin-contracts__detail-label']} htmlFor="updown-duration">
                    Round length (fixed for the market&apos;s life)
                  </label>
                  <select
                    id="updown-duration"
                    className={styles['admin-contracts__input']}
                    value={newMarkets.duration}
                    onChange={(event) => setNewMarkets((prev) => ({ ...prev, duration: event.target.value, picked: [] }))}
                  >
                    {DURATIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles['admin-contracts__input-group']}>
                  <span className={styles['admin-contracts__detail-label']}>Coins</span>
                  <div className={styles['admin-contracts__filters']}>
                    {coinChoices.map((ticker) => {
                      const listed = listedAtLength.has(ticker)
                      const picked = newMarkets.picked.includes(ticker)
                      return (
                        <button
                          key={ticker}
                          type="button"
                          aria-pressed={picked}
                          disabled={listed}
                          title={listed ? 'Already a market at this length' : undefined}
                          className={clsx(styles['admin-contracts__chip'], picked && styles['admin-contracts__chip--active'])}
                          onClick={() =>
                            setNewMarkets((prev) => ({ ...prev, picked: picked ? prev.picked.filter((item) => item !== ticker) : [...prev.picked, ticker] }))
                          }
                        >
                          {picked ? '✓ ' : ''}
                          {ticker}
                          {listed ? ' · listed' : ''}
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    className={button('secondary')}
                    onClick={() => setNewMarkets((prev) => ({ ...prev, picked: PRESET_COINS.filter((ticker) => !listedAtLength.has(ticker)) }))}
                  >
                    Pick all unlisted
                  </button>
                </div>
                <div className={styles['admin-contracts__input-group']}>
                  <label className={styles['admin-contracts__detail-label']} htmlFor="updown-custom">
                    Other tickers, comma separated (the keeper must find at least two exchanges quoting each)
                  </label>
                  <input
                    id="updown-custom"
                    className={styles['admin-contracts__input']}
                    value={newMarkets.custom}
                    placeholder="ADA, AVAX"
                    onChange={(event) => setNewMarkets((prev) => ({ ...prev, custom: event.target.value.toUpperCase() }))}
                  />
                </div>
                {[
                  { key: 'minBet', label: 'Minimum bet, LYX' },
                  { key: 'maxWallet', label: 'Max per wallet per round, LYX (0 = no cap)' },
                  { key: 'maxRound', label: 'Max pot per round, LYX (0 = no cap)' },
                  { key: 'maxMovePercent', label: 'Reject a price that moves more than this % from the last round (0 = off)' },
                ].map((field) => (
                  <div key={field.key} className={styles['admin-contracts__input-group']}>
                    <label className={styles['admin-contracts__detail-label']} htmlFor={`updown-new-${field.key}`}>
                      {field.label}
                    </label>
                    <input
                      id={`updown-new-${field.key}`}
                      className={styles['admin-contracts__input']}
                      inputMode="decimal"
                      value={newMarkets[field.key]}
                      onChange={(event) => setNewMarkets((prev) => ({ ...prev, [field.key]: event.target.value.replace(/[^0-9.]/g, '') }))}
                    />
                  </div>
                ))}
                {customTickers.some((ticker) => !tickerValid(ticker)) && (
                  <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>Tickers are letters and digits, up to 12.</div>
                )}
                {Object.entries(txs)
                  .filter(([key]) => key.startsWith('add-'))
                  .map(([key]) => (
                    <div key={key}>
                      <span className={styles['admin-contracts__detail-label']}>{key.slice(4)}</span> {txNote(key)}
                    </div>
                  ))}
                <div className={styles['admin-contracts__actions']}>
                  <button type="button" className={button('primary')} disabled={!canAdmin || busy || !newMarketsValid} onClick={addMarkets}>
                    {newMarketCount > 1 ? `Add ${newMarketCount} markets (${newMarketCount} transactions)` : 'Add market'}
                  </button>
                </div>
              </div>
            </div>

            {/* --- Markets --- */}
            <div className={styles['admin-contracts__card']}>
              <div className={styles['admin-contracts__card-header']}>
                <h3 className={styles['admin-contracts__card-title']}>Markets</h3>
                <span className={styles['admin-contracts__badge']}>{reading.markets.length}</span>
              </div>
              <div className={styles['admin-contracts__details']}>
                {!reading.markets.length && <p className={styles['admin-contracts__hint']}>No markets yet. Add some on the left.</p>}
                {reading.markets.map((market) => {
                  const draft = limitDrafts[market.id] || { minBet: '', maxWallet: '', maxRound: '', maxMovePercent: '' }
                  const parsed = { minBet: toWei(draft.minBet), maxWallet: toWei(draft.maxWallet || '0'), maxRound: toWei(draft.maxRound || '0'), maxMoveBps: Math.round(Number(draft.maxMovePercent) * 100) }
                  const valid = parsed.minBet !== null && parsed.maxWallet !== null && parsed.maxRound !== null && parsed.maxMoveBps >= 0 && parsed.maxMoveBps <= 10_000
                  const changed =
                    valid &&
                    (parsed.minBet !== market.minBet || parsed.maxWallet !== market.maxWalletBet || parsed.maxRound !== market.maxRoundPool || parsed.maxMoveBps !== market.maxMoveBps)
                  const edit = (key) => (event) => setLimitDrafts((prev) => ({ ...prev, [market.id]: { ...draft, [key]: event.target.value.replace(/[^0-9.]/g, '') } }))
                  return (
                    <details key={market.id} className={styles['admin-contracts__list-row']}>
                      <summary>
                        <strong>
                          #{market.id} {market.symbol} · {lengthLabel(market.duration)}
                        </strong>{' '}
                        <span className={styles['admin-contracts__detail-label']}>
                          {market.active ? 'betting on' : 'betting off'} · min {lyx(market.minBet)} · wallet {capLabel(market.maxWalletBet)} · pot {capLabel(market.maxRoundPool)} · max move{' '}
                          {market.maxMoveBps ? `${market.maxMoveBps / 100}%` : 'off'}
                        </span>
                      </summary>
                      <div className={styles['admin-contracts__edit-form']}>
                        <div className={styles['admin-contracts__field-row']}>
                          <input className={styles['admin-contracts__input']} aria-label="Minimum bet, LYX" title="Minimum bet, LYX" value={draft.minBet} onChange={edit('minBet')} />
                          <input className={styles['admin-contracts__input']} aria-label="Max per wallet, LYX" title="Max per wallet, LYX (0 = no cap)" value={draft.maxWallet} onChange={edit('maxWallet')} />
                          <input className={styles['admin-contracts__input']} aria-label="Max pot, LYX" title="Max pot, LYX (0 = no cap)" value={draft.maxRound} onChange={edit('maxRound')} />
                          <input className={styles['admin-contracts__input']} aria-label="Max move, %" title="Max move between rounds, % (0 = off)" value={draft.maxMovePercent} onChange={edit('maxMovePercent')} />
                        </div>
                        <p className={styles['admin-contracts__hint']}>Minimum bet · max per wallet · max pot (LYX, 0 = no cap) · max move %. New caps apply to bets from now on.</p>
                        {txNote(`limits-${market.id}`)}
                        {txNote(`active-${market.id}`)}
                        <div className={styles['admin-contracts__actions']}>
                          <button
                            type="button"
                            className={button('primary')}
                            disabled={!canAdmin || busy || !changed}
                            onClick={() => send(`limits-${market.id}`, 'setMarketLimits', [BigInt(market.id), parsed.minBet, parsed.maxWallet, parsed.maxRound, BigInt(parsed.maxMoveBps)])}
                          >
                            Save caps
                          </button>
                          <button
                            type="button"
                            className={button('secondary')}
                            disabled={!canAdmin || busy}
                            onClick={() => send(`active-${market.id}`, 'setMarketActive', [BigInt(market.id), !market.active])}
                          >
                            {market.active ? 'Turn betting off' : 'Turn betting on'}
                          </button>
                        </div>
                        {market.active && (
                          <p className={styles['admin-contracts__hint']}>Turning betting off hides the coin from the page; rounds already staked still settle and pay.</p>
                        )}
                      </div>
                    </details>
                  )
                })}
              </div>
            </div>
          </>
        )}

      </div>
    </section>
  )
}
