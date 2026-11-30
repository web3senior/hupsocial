/* @file app/admin/globes/page.jsx */
'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { formatUnits, parseUnits } from 'viem'
import { useBalance, useConnection, useReadContracts } from 'wagmi'
import PageTitle from '@/components/PageTitle'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { GLOBE_DECOR, GLOBE_DECOR_ADDRESS, GLOBE_METADATA_URLS, GLOBES_ADDRESS, GLOBES_CHAIN_ID } from '@/config/globes'
import { sameAddress, shortAddress } from '@/lib/address'
import { decodeVerifiableURI, encodeVerifiableURI } from '@/lib/drops'
import { GLOBE_DECOR_ABI, GLOBES_ABI } from '@/lib/globeContracts'
import { formatLyx, sendGlobeTx } from '@/lib/globeTx'
import { LSP4_METADATA_KEY, LSP8_TOKEN_METADATA_BASE_URI_KEY } from '@/lib/lsp4'
import { shortTxError } from '@/lib/utils'
import styles from './page.module.scss'

const METADATA_KEYS = [LSP4_METADATA_KEY, LSP8_TOKEN_METADATA_BASE_URI_KEY]
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })

const resultOf = (entry) => (entry?.status === 'success' ? entry.result : undefined)
const globesContract = { address: GLOBES_ADDRESS, abi: GLOBES_ABI, chainId: GLOBES_CHAIN_ID }
const decorContract = { address: GLOBE_DECOR_ADDRESS, abi: GLOBE_DECOR_ABI, chainId: GLOBES_CHAIN_ID }

/** A datetime-local value to unix seconds; empty means "no limit" (0). */
const toSeconds = (value) => (value ? Math.floor(new Date(value).getTime() / 1000) : 0)

/** The starting row for each catalog item: its launch terms from config/globes.js. */
const initialDraft = () =>
  Object.fromEntries(GLOBE_DECOR.map((item) => [item.typeId, { price: item.price, supply: String(item.supply), startsAt: '', endsAt: '' }]))

/**
 * The admin's Hup Globes desk, for whoever owns the contracts onchain: create the whole decor
 * catalog in one transaction (createItemTypes, in config/globes.js order so the ids match), point
 * both collections at their LSP4 metadata, and withdraw mint and decor sales. Every change is a
 * transaction from the owner wallet; nothing here goes through the server.
 */
export default function GlobesAdminPage() {
  const { address, chain: walletChain } = useConnection()
  const configured = Boolean(GLOBES_ADDRESS && GLOBE_DECOR_ADDRESS)
  const [draft, setDraft] = useState(initialDraft)
  const [busy, setBusy] = useState(null)

  const read = useReadContracts({
    contracts: configured
      ? [
          { ...globesContract, functionName: 'owner' },
          { ...decorContract, functionName: 'owner' },
          { ...decorContract, functionName: 'itemTypeCount' },
          { ...globesContract, functionName: 'getDataBatch', args: [METADATA_KEYS] },
          { ...decorContract, functionName: 'getDataBatch', args: [METADATA_KEYS] },
          ...GLOBE_DECOR.map((item) => ({ ...decorContract, functionName: 'itemTypes', args: [BigInt(item.typeId)] })),
        ]
      : [],
    query: { enabled: configured },
  })
  const globesBalance = useBalance({ address: GLOBES_ADDRESS || undefined, chainId: GLOBES_CHAIN_ID, query: { enabled: configured } })
  const decorBalance = useBalance({ address: GLOBE_DECOR_ADDRESS || undefined, chainId: GLOBES_CHAIN_ID, query: { enabled: configured } })

  const [globesOwner, decorOwner, countEntry, globesData, decorData, ...typeEntries] = read.data || []
  const ownsGlobes = sameAddress(address, resultOf(globesOwner))
  const ownsDecor = sameAddress(address, resultOf(decorOwner))
  const itemTypeCount = resultOf(countEntry) !== undefined ? Number(resultOf(countEntry)) : undefined
  const missing = useMemo(() => (itemTypeCount === undefined ? [] : GLOBE_DECOR.filter((item) => item.typeId > itemTypeCount)), [itemTypeCount])

  const refresh = () => Promise.all([read.refetch(), globesBalance.refetch(), decorBalance.refetch()])

  /** Sends one owner transaction, toasts the outcome and refreshes everything shown. */
  const run = async (key, request, success) => {
    setBusy(key)
    try {
      await sendGlobeTx({ account: address, walletChainId: walletChain?.id, ...request })
      toast(success, 'success')
      await refresh()
    } catch (error) {
      toast(shortTxError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  // --- Catalog ---
  const draftErrors = useMemo(() => {
    const errors = {}
    for (const item of missing) {
      const row = draft[item.typeId]
      const supply = Number(row.supply)
      if (!Number.isInteger(supply) || supply < 1) errors[item.typeId] = 'Supply must be at least 1'
      else if (!/^\d+(\.\d+)?$/.test(row.price.trim())) errors[item.typeId] = 'Price in LYX, like 5 or 2.5'
      else if (row.endsAt && toSeconds(row.endsAt) <= toSeconds(row.startsAt)) errors[item.typeId] = 'The sale must end after it starts'
    }
    return errors
  }, [draft, missing])

  const createCatalog = () => {
    // Ids are assigned in order, so a gap would shift every item after it: always the next ones
    const items = missing.map((item) => {
      const row = draft[item.typeId]
      return {
        price: parseUnits(row.price.trim(), 18),
        maxSupply: Number(row.supply),
        saleStartsAt: toSeconds(row.startsAt),
        saleEndsAt: toSeconds(row.endsAt),
        inscribable: Boolean(item.inscribable),
      }
    })
    run('catalog', { address: GLOBE_DECOR_ADDRESS, abi: GLOBE_DECOR_ABI, functionName: 'createItemTypes', args: [items] }, `Created ${items.length} item types`)
  }

  // --- Metadata ---
  const writeMetadata = async (which) => {
    const isGlobes = which === 'globes'
    const collectionUrl = isGlobes ? GLOBE_METADATA_URLS.globesCollection() : GLOBE_METADATA_URLS.decorCollection()
    const baseUrl = isGlobes ? GLOBE_METADATA_URLS.globesBase() : GLOBE_METADATA_URLS.decorBase()
    setBusy(`meta-${which}`)
    let document
    try {
      // The exact bytes served are what the VerifiableURI's hash has to match
      const response = await fetch(collectionUrl, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      document = await response.text()
    } catch (error) {
      toast(`Could not load ${collectionUrl} (${error.message}). Is the site with these routes live there?`, 'error')
      setBusy(null)
      return
    }
    setBusy(null)
    await run(
      `meta-${which}`,
      {
        address: isGlobes ? GLOBES_ADDRESS : GLOBE_DECOR_ADDRESS,
        abi: isGlobes ? GLOBES_ABI : GLOBE_DECOR_ABI,
        functionName: 'setDataBatch',
        args: [METADATA_KEYS, [encodeVerifiableURI(collectionUrl, document), encodeVerifiableURI(baseUrl)]],
      },
      `${isGlobes ? 'Hup Globes' : 'Hup Globe Decor'} metadata written`,
    )
  }

  const currentMetadata = (entry) => {
    const values = resultOf(entry)
    if (!values) return null
    return { collection: decodeVerifiableURI(values[0])?.url || null, base: decodeVerifiableURI(values[1])?.url || null }
  }

  // --- Withdraw ---
  const withdraw = (which) => {
    const isGlobes = which === 'globes'
    const balance = (isGlobes ? globesBalance : decorBalance).data?.value ?? 0n
    run(
      `withdraw-${which}`,
      { address: isGlobes ? GLOBES_ADDRESS : GLOBE_DECOR_ADDRESS, abi: isGlobes ? GLOBES_ABI : GLOBE_DECOR_ABI, functionName: 'withdraw', args: [address, balance] },
      `Withdrew ${formatLyx(balance)}`,
    )
  }

  const busyLabel = (key, label, idle) => (busy === key ? <><Spinner size={14} label={label} /> {label}</> : idle)

  if (!configured) {
    return (
      <div className={clsx('__container', styles.admin)} data-width="xxlarge">
        <PageTitle name="Hup Globes" />
        <div className={styles.admin__gate}>
          <p className={styles.admin__lead}>
            Deploy HupGlobes and HupGlobeDecor from <code>src/tests/deploy.html</code>, then put both addresses in <code>src/config/contracts.js</code> under <code>chain42</code> (<code>globes</code>, <code>globeDecor</code>). This page takes it from there.
          </p>
          <Link href="/admin">Back to admin</Link>
        </div>
      </div>
    )
  }

  if (!address || (read.data && !ownsGlobes && !ownsDecor)) {
    return (
      <div className={clsx('__container', styles.admin)} data-width="xxlarge">
        <PageTitle name="Hup Globes" />
        <div className={styles.admin__gate}>
          <p className={styles.admin__lead}>
            {address ? `Connect the wallet that owns the Globes contracts. This one (${shortAddress(address)}) doesn't.` : 'Connect the wallet that owns the Globes contracts.'}
          </p>
        </div>
      </div>
    )
  }

  const globesMeta = currentMetadata(globesData)
  const decorMeta = currentMetadata(decorData)

  return (
    <div className={clsx('__container', styles.admin)} data-width="xxlarge">
      <PageTitle name="Hup Globes" />

      <section className={styles.admin__card}>
        <h2 className={styles.admin__heading}>Contracts</h2>
        <div className={styles.admin__contracts}>
          {[
            ['globes', 'HupGlobes', GLOBES_ADDRESS, globesBalance, ownsGlobes, 'Mint fees'],
            ['decor', 'HupGlobeDecor', GLOBE_DECOR_ADDRESS, decorBalance, ownsDecor, 'Decor sales'],
          ].map(([key, name, contractAddress, balance, owns, what]) => (
            <div key={key} className={styles.admin__contract}>
              <span className={styles.admin__name}>{name}</span>
              <code className={styles.admin__address}>{contractAddress}</code>
              <span className={styles.admin__muted}>{owns ? 'You own it' : 'Owned by another wallet'}</span>
              <span>{what}: {balance.data ? `${lyx.format(Number(formatUnits(balance.data.value, 18)))} LYX` : '…'}</span>
              <button type="button" className={styles.admin__button} disabled={!owns || !balance.data?.value || Boolean(busy)} onClick={() => withdraw(key)}>
                {busyLabel(`withdraw-${key}`, 'Withdrawing…', 'Withdraw all to me')}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.admin__card}>
        <h2 className={styles.admin__heading}>Decor catalog</h2>
        <p className={styles.admin__lead}>
          {itemTypeCount === undefined
            ? 'Reading the contract…'
            : missing.length
              ? `${itemTypeCount} of ${GLOBE_DECOR.length} item types exist onchain. Check the launch terms below, then create the rest in one transaction. Every item is a limited edition; leave the dates empty for no sale window.`
              : `All ${GLOBE_DECOR.length} item types exist onchain.`}
        </p>
        <div className={styles['admin__table-wrap']}>
          <table className={styles.admin__table}>
            <thead>
              <tr>
                <th>#</th>
                <th>Item</th>
                <th>Price (LYX)</th>
                <th>Supply</th>
                <th>Sale opens</th>
                <th>Sale ends</th>
                <th>Onchain</th>
              </tr>
            </thead>
            <tbody>
              {GLOBE_DECOR.map((item, i) => {
                const created = itemTypeCount !== undefined && item.typeId <= itemTypeCount
                const type = resultOf(typeEntries[i])
                const row = draft[item.typeId]
                const set = (field) => (event) => setDraft((current) => ({ ...current, [item.typeId]: { ...current[item.typeId], [field]: event.target.value } }))
                return (
                  <tr key={item.typeId} className={clsx(created && styles['admin__row--done'])}>
                    <td>{item.typeId}</td>
                    <td>
                      {item.icon || ''} {item.name}
                      {item.inscribable && <span className={styles.admin__tag}>takes text</span>}
                      {draftErrors[item.typeId] && <span className={styles.admin__error}>{draftErrors[item.typeId]}</span>}
                    </td>
                    {created ? (
                      <>
                        <td>{type ? lyx.format(Number(formatUnits(type[0], 18))) : '…'}</td>
                        <td>{type ? `${type[2]} / ${type[1]}` : '…'}</td>
                        <td colSpan={2} className={styles.admin__muted}>{type && (type[3] || type[4]) ? 'Windowed sale' : 'No window'}</td>
                        <td>{type ? (type[5] ? 'Live' : 'Paused') : '…'}</td>
                      </>
                    ) : (
                      <>
                        <td><input className={styles.admin__input} value={row.price} onChange={set('price')} inputMode="decimal" aria-label={`${item.name} price`} /></td>
                        <td><input className={styles.admin__input} value={row.supply} onChange={set('supply')} inputMode="numeric" aria-label={`${item.name} supply`} /></td>
                        <td><input className={styles.admin__input} type="datetime-local" value={row.startsAt} onChange={set('startsAt')} aria-label={`${item.name} sale opens`} /></td>
                        <td><input className={styles.admin__input} type="datetime-local" value={row.endsAt} onChange={set('endsAt')} aria-label={`${item.name} sale ends`} /></td>
                        <td className={styles.admin__muted}>Not yet</td>
                      </>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {missing.length > 0 && (
          <button
            type="button"
            className={clsx(styles.admin__button, styles['admin__button--primary'])}
            disabled={!ownsDecor || Object.keys(draftErrors).length > 0 || Boolean(busy)}
            onClick={createCatalog}
          >
            {busyLabel('catalog', 'Creating…', `Create items ${missing[0].typeId}–${missing[missing.length - 1].typeId} in one transaction`)}
          </button>
        )}
      </section>

      <section className={styles.admin__card}>
        <h2 className={styles.admin__heading}>Token metadata</h2>
        <p className={styles.admin__lead}>
          Points each collection at its LSP4 document and every token at <code>/api/v1/globes/…/metadata/&lt;number&gt;</code>, so wallets and marketplaces show names, traits and pictures. The collection document is hashed as served, so run this from the live site after deploying it.
        </p>
        {[
          ['globes', 'HupGlobes', globesMeta, GLOBE_METADATA_URLS.globesCollection(), GLOBE_METADATA_URLS.globesBase(), ownsGlobes],
          ['decor', 'HupGlobeDecor', decorMeta, GLOBE_METADATA_URLS.decorCollection(), GLOBE_METADATA_URLS.decorBase(), ownsDecor],
        ].map(([key, name, current, collectionUrl, baseUrl, owns]) => (
          <div key={key} className={styles.admin__meta}>
            <span className={styles.admin__name}>{name}</span>
            <dl className={styles.admin__pairs}>
              <dt>Collection</dt>
              <dd><code>{current?.collection || 'not set'}</code>{current?.collection !== collectionUrl && <span className={styles.admin__muted}> → {collectionUrl}</span>}</dd>
              <dt>Token base</dt>
              <dd><code>{current?.base || 'not set'}</code>{current?.base !== baseUrl && <span className={styles.admin__muted}> → {baseUrl}</span>}</dd>
            </dl>
            <button type="button" className={styles.admin__button} disabled={!owns || Boolean(busy)} onClick={() => writeMetadata(key)}>
              {busyLabel(`meta-${key}`, 'Writing…', current?.collection === collectionUrl && current?.base === baseUrl ? 'Write again' : 'Write metadata')}
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}
