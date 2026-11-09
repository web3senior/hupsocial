'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { isAddress } from 'viem'
import { useConnection, useSignMessage } from 'wagmi'
import { ArrowSquareOutIcon, CheckIcon, CopyIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react'
import SegmentedControl from '@/components/ui/SegmentedControl'
import NativeDialog from '@/components/ui/NativeDialog'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS } from '@/config/launchpadChains'
import { compareStocks } from '@/config/launchpadStocks'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { shortAddress } from '@/lib/launchpad/format'
import { pairMessage } from '@/lib/launchpad/pairMessage'
import styles from './page.module.scss'
import table from './StockPairsSection.module.scss'

const FLAG_TEXT = {
  pausable: 'can be paused by its issuer',
  blocklist: 'can block addresses',
  rebasing: 'looks rebasing (balances may move on their own)',
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()

/**
 * The admin's list of tokenized stocks a coin can pair with: inspect a token, list it with a signature
 * from the admin wallet, and enable or disable listed ones. Disabling hides a stock from new launches;
 * coins already paired with it keep trading.
 */
export default function StockPairsSection() {
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const { data: stocks, mutate } = useSWR('/api/v1/launchpad/pairs', fetchData)
  const [chainKey, setChainKey] = useState(LAUNCH_CHAIN_KEYS[0])
  const [token, setToken] = useState('')
  const [company, setCompany] = useState('')
  const [priceKey, setPriceKey] = useState('')
  const [inspected, setInspected] = useState(null)
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null)
  const [copied, setCopied] = useState(null)
  // Grouped by chain in the launch page's chain order, each chain's stocks in the order coins are offered them
  const sortedStocks = [...(stocks ?? [])].sort(
    (a, b) => LAUNCH_CHAIN_KEYS.indexOf(a.chainKey) - LAUNCH_CHAIN_KEYS.indexOf(b.chainKey) || compareStocks(a, b),
  )
  const { data: prices } = usePairPrices()

  const inspect = async () => {
    setBusy('inspect')
    setResult(null)
    setInspected(null)
    try {
      const res = await fetch(`/api/v1/admin/launchpad-pairs?chain=${chainKey}&address=${token}&price=${encodeURIComponent(priceKey.trim())}`)
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      setInspected(json.data)
    } catch (error) {
      setResult({ ok: false, text: error.message })
    } finally {
      setBusy(null)
    }
  }

  /** Signs one change over exactly what will be written, and sends it. */
  const submit = async (fields) => {
    setBusy(`${fields.action}:${fields.address}`)
    setResult(null)
    try {
      const nonceRes = await fetch('/api/v1/auth/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet_address: address }),
      })
      const { nonce } = await nonceRes.json()
      if (!nonce) throw new Error('Could not get a nonce')
      const signature = await signMessageAsync({ message: pairMessage({ ...fields, nonce }) })
      const res = await fetch('/api/v1/admin/launchpad-pairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, nonce, signature, chainId }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      const done = { add: `${fields.symbol} listed on ${LAUNCH_CHAINS[fields.chainKey].name}.`, edit: 'Stock updated.', enable: 'Stock enabled.', disable: 'Stock disabled.' }
      setResult({ ok: true, text: done[fields.action] })
      if (fields.action === 'add') {
        setToken('')
        setCompany('')
        setPriceKey('')
        setInspected(null)
      }
      mutate()
      return true
    } catch (error) {
      setResult({ ok: false, text: error.shortMessage || error.message })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Editing one listed stock: its company and price key, checked against DefiLlama before saving
  const editRef = useRef(null)
  const [editing, setEditing] = useState(null)
  const [editCompany, setEditCompany] = useState('')
  const [editPriceKey, setEditPriceKey] = useState('')
  const [editCheck, setEditCheck] = useState(null)

  const openEdit = (stock) => {
    setEditing(stock)
    setEditCompany(stock.company)
    setEditPriceKey(stock.priceKey)
    setEditCheck(null)
    setResult(null)
    editRef.current?.open()
  }

  const checkEdit = async () => {
    setBusy('check')
    setEditCheck(null)
    try {
      const res = await fetch(`/api/v1/admin/launchpad-pairs?chain=${editing.chainKey}&address=${editing.address}&price=${encodeURIComponent(editPriceKey.trim())}`)
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      setEditCheck({ ok: json.data.usd > 0, usd: json.data.usd })
    } catch (error) {
      setEditCheck({ ok: false, error: error.message })
    } finally {
      setBusy(null)
    }
  }

  const saveEdit = async () => {
    const saved = await submit({ action: 'edit', chainKey: editing.chainKey, address: editing.address, company: editCompany.trim(), priceKey: editPriceKey.trim() })
    if (saved) editRef.current?.close()
  }

  const editChanged = editing && (editCompany.trim() !== editing.company || editPriceKey.trim() !== editing.priceKey)
  // A new price key must be checked first; renaming the company alone keeps the price that works
  const priceKeyChanged = editing && editPriceKey.trim() !== editing.priceKey
  const canSave = editing && editCompany.trim() && editPriceKey.trim() && editChanged && (!priceKeyChanged || editCheck?.ok) && !busy

  const copyAddress = async (stock) => {
    try {
      await navigator.clipboard.writeText(stock.address)
      setCopied(`${stock.chainKey}:${stock.address}`)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      setResult({ ok: false, text: 'Could not copy the address.' })
    }
  }

  const list = () =>
    submit({
      action: 'add',
      chainKey,
      address: inspected.address,
      symbol: inspected.symbol,
      company: company.trim(),
      decimals: inspected.decimals,
      priceKey: priceKey.trim(),
      acknowledge: inspected.flags.length > 0,
    })

  const canList = inspected && inspected.symbol && company.trim() && inspected.usd > 0 && !busy
  // Listing is signed by the admin wallet, so say which one when it is not the one connected
  const notAdmin = Boolean(address && ADMIN_WALLET && address.toLowerCase() !== ADMIN_WALLET)
  const walletHint = !address
    ? 'Connect the admin wallet to list a stock: the listing is signed with it.'
    : notAdmin
      ? `Connected as ${shortAddress(address, 4)}; only the admin wallet ${shortAddress(ADMIN_WALLET, 4)} can list.`
      : null

  return (
    <section className={styles['launchpad-deploy__card']}>
      <div className={styles['launchpad-deploy__card-header']}>
        <h2 className={styles['launchpad-deploy__card-title']}>Stock pairs</h2>
      </div>
      <p className={styles['launchpad-deploy__note']}>
        Tokenized stocks a coin can pair with, per chain. List only an issuer&rsquo;s own token whose balance never moves on its own, and mind the legal
        terms for its holders. Disabling hides a stock from new launches; coins already paired with it keep trading.
      </p>

      <SegmentedControl label="Chain" value={chainKey} onChange={(key) => (setChainKey(key), setInspected(null))} options={LAUNCH_CHAIN_KEYS.map((key) => ({ value: key, label: LAUNCH_CHAINS[key].shortName }))} />
      <label className={styles['launchpad-deploy__field']}>
        <span className={styles['launchpad-deploy__label']}>Token address on {LAUNCH_CHAINS[chainKey].name}</span>
        <input className={styles['launchpad-deploy__input']} value={token} placeholder="0x…" spellCheck={false} onChange={(event) => (setToken(event.target.value.trim()), setInspected(null))} />
      </label>
      <label className={styles['launchpad-deploy__field']}>
        <span className={styles['launchpad-deploy__label']}>Company</span>
        <input className={styles['launchpad-deploy__input']} value={company} placeholder="Apple" onChange={(event) => setCompany(event.target.value)} />
      </label>
      <label className={styles['launchpad-deploy__field']}>
        <span className={styles['launchpad-deploy__label']}>DefiLlama price key</span>
        <input className={styles['launchpad-deploy__input']} value={priceKey} placeholder="coingecko:apple-xstock" spellCheck={false} onChange={(event) => (setPriceKey(event.target.value), setInspected(null))} />
      </label>

      {inspected && (
        <dl className={styles['launchpad-deploy__meta']}>
          <div>
            <dt>Token</dt>
            <dd>
              {inspected.symbol} · {inspected.name} · {inspected.decimals} decimals
            </dd>
          </div>
          <div>
            <dt>Price</dt>
            <dd>{inspected.usd > 0 ? usd.format(inspected.usd) : 'none found for that key'}</dd>
          </div>
          <div>
            <dt>Warnings</dt>
            <dd className={clsx(inspected.flags.length && styles['launchpad-deploy__note--warning'])}>
              {inspected.flags.length ? inspected.flags.map((flag) => FLAG_TEXT[flag]).join('; ') : 'none found'}
            </dd>
          </div>
        </dl>
      )}

      <div className={styles['launchpad-deploy__actions']}>
        <button type="button" className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'])} disabled={!isAddress(token) || Boolean(busy)} onClick={inspect}>
          Inspect
        </button>
        <button type="button" className={styles['launchpad-deploy__button']} disabled={!canList || !address || notAdmin} onClick={list}>
          {inspected?.flags.length ? 'List it despite the warnings' : 'List it'}
        </button>
      </div>
      {inspected && walletHint && <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--warning'])}>{walletHint}</p>}
      {result && <p className={clsx(styles['launchpad-deploy__note'], !result.ok && styles['launchpad-deploy__note--error'])}>{result.text}</p>}

      {stocks && stocks.length === 0 ? (
        <p className={styles['launchpad-deploy__note']}>No stocks listed yet: coins pair with their chain&rsquo;s gas coin only.</p>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col">Chain</th>
                <th scope="col">Contract</th>
                <th scope="col" className={table['table__cell--num']}>Price</th>
                <th scope="col">Status</th>
                <th scope="col" className={table['table__cell--end']}>
                  <span className={table.table__hidden}>Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedStocks.map((stock) => {
                const id = `${stock.chainKey}:${stock.address}`
                const chain = LAUNCH_CHAINS[stock.chainKey]
                const price = prices?.[stock.address]
                return (
                  <tr key={id} className={clsx(!stock.enabled && table['table__row--off'])}>
                    <td>
                      <span className={table.stock}>
                        <strong>{stock.symbol}</strong>
                        <span>{stock.company}</span>
                      </span>
                    </td>
                    <td>
                      <span className={table.chain}>
                        {chain && <img src={chain.iconUrl} alt="" width={16} height={16} />}
                        {chain?.shortName ?? stock.chainKey}
                      </span>
                    </td>
                    <td>
                      <span className={table.contract}>
                        <code title={stock.address}>{shortAddress(stock.address, 4)}</code>
                        <button type="button" className={table.icon} onClick={() => copyAddress(stock)} aria-label={`Copy the ${stock.symbol} address`} title="Copy address">
                          {copied === id ? <CheckIcon size={14} aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
                        </button>
                        {chain && (
                          <a className={table.icon} href={`${chain.explorer}/token/${stock.address}`} target="_blank" rel="noopener noreferrer" aria-label={`View ${stock.symbol} on the explorer`} title="View on explorer">
                            <ArrowSquareOutIcon size={14} aria-hidden="true" />
                          </a>
                        )}
                      </span>
                    </td>
                    <td className={table['table__cell--num']}>
                      {price > 0 ? usd.format(price) : <span className={table.muted}>no price</span>}
                    </td>
                    <td>
                      <span className={table.status}>
                        <span className={clsx(table.pill, stock.enabled ? table['pill--on'] : table['pill--off'])}>{stock.enabled ? 'Enabled' : 'Disabled'}</span>
                        {stock.flags.map((flag) => (
                          <span key={flag} className={clsx(table.pill, flag === 'rebasing' ? table['pill--danger'] : table['pill--warn'])} title={FLAG_TEXT[flag]}>
                            {flag}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className={table['table__cell--end']}>
                      <span className={table.actions}>
                        <button type="button" className={table.action} disabled={Boolean(busy) || !address || notAdmin} onClick={() => openEdit(stock)}>
                          <PencilSimpleIcon size={14} aria-hidden="true" /> Edit
                        </button>
                        <button
                          type="button"
                          className={table.action}
                          disabled={Boolean(busy) || !address || notAdmin}
                          onClick={() => submit({ action: stock.enabled ? 'disable' : 'enable', chainKey: stock.chainKey, address: stock.address })}
                        >
                          {busy === `${stock.enabled ? 'disable' : 'enable'}:${stock.address}` ? 'Signing…' : stock.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <NativeDialog ref={editRef} className={table.dialog} lightDismiss onExited={() => setEditing(null)}>
        {editing && (
          <>
            <header className={table.dialog__header}>
              <h3 className={table.dialog__title}>
                Edit {editing.symbol} · {LAUNCH_CHAINS[editing.chainKey]?.name ?? editing.chainKey}
              </h3>
              <button type="button" className={table.icon} onClick={() => editRef.current?.close()} aria-label="Close">
                <XIcon size={16} aria-hidden="true" />
              </button>
            </header>
            <div className={table.dialog__body}>
              <p className={styles['launchpad-deploy__note']}>
                The token, its symbol and decimals are read onchain and stay as they are. A new price key is checked against DefiLlama before it can be saved.
              </p>
              <code className={table.dialog__address}>{editing.address}</code>
              <label className={styles['launchpad-deploy__field']}>
                <span className={styles['launchpad-deploy__label']}>Company</span>
                <input className={styles['launchpad-deploy__input']} value={editCompany} onChange={(event) => setEditCompany(event.target.value)} />
              </label>
              <label className={styles['launchpad-deploy__field']}>
                <span className={styles['launchpad-deploy__label']}>DefiLlama price key</span>
                <input
                  className={styles['launchpad-deploy__input']}
                  value={editPriceKey}
                  spellCheck={false}
                  onChange={(event) => (setEditPriceKey(event.target.value), setEditCheck(null))}
                />
              </label>
              {editCheck && (
                <p className={clsx(styles['launchpad-deploy__note'], !editCheck.ok && styles['launchpad-deploy__note--error'])}>
                  {editCheck.ok ? `Price found: ${usd.format(editCheck.usd)}` : editCheck.error || 'No price for that key.'}
                </p>
              )}
              {result && !result.ok && <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--error'])}>{result.text}</p>}
            </div>
            <footer className={table.dialog__footer}>
              <button type="button" className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'])} disabled={!editPriceKey.trim() || Boolean(busy)} onClick={checkEdit}>
                {busy === 'check' ? 'Checking…' : 'Check price'}
              </button>
              <button type="button" className={styles['launchpad-deploy__button']} disabled={!canSave} onClick={saveEdit}>
                {busy?.startsWith('edit:') ? 'Signing…' : 'Save'}
              </button>
            </footer>
          </>
        )}
      </NativeDialog>
    </section>
  )
}
