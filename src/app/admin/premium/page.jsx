/* @file app/admin/premium/page.jsx */
'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection, useSignMessage } from 'wagmi'
import PageTitle from '@/components/PageTitle'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { requestAuthNonce } from '@/lib/api'
import { isEvmAddress, shortAddress } from '@/lib/address'
import { resolveChain } from '@/lib/chains'
import { PLAN_LABELS, PREMIUM_MAX_GRANT_DAYS, PREMIUM_MAX_PRICE_USD, PREMIUM_MIN_PRICE_USD, durationLabel, premiumAdminMessage } from '@/lib/premium'
import useAdminPass from '../_components/useAdminPass'
import styles from './page.module.scss'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const ADMIN_KEY = '/api/v1/admin/premium'
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })
const coin = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

const ORDER_LABEL = { open: 'Unpaid', paid: 'Paid' }

/**
 * The admin's Hup Premium desk. Premium is sold offchain: buyers send any Hup mainnet's coin to the
 * treasury and the server checks the transfer. Here the admin sets the dollar prices, credits time,
 * gives or takes back complimentary premium, and settles orders whose buyer left before the payment
 * confirmed. Reads need the admin pass; every change is signed by the admin wallet.
 */
export default function PremiumAdminPage() {
  const { address, isConnected, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const isAdmin = isConnected && address?.toLowerCase() === ADMIN_WALLET
  const adminPass = useAdminPass(isAdmin ? address : undefined)
  const { data, error, mutate } = useSWR(isAdmin && adminPass.unlocked ? ADMIN_KEY : null, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)

  /** Signs one action with the admin wallet and applies it. Returns true when it went through. */
  const act = async (key, fields, success) => {
    if (busy) return false
    setBusy(key)
    try {
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Could not start the signature')
      const signature = await signMessageAsync({ message: premiumAdminMessage({ ...fields, nonce }) })
      const response = await fetch(ADMIN_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, nonce, signature, chainId }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success) throw new Error(result.error || 'That change did not go through')
      toast(success, 'success')
      await mutate()
      return true
    } catch (err) {
      if (!/rejected|denied|cancel/i.test(err?.shortMessage || err?.message || '')) toast(err.shortMessage || err.message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  const gate = (content) => (
    <>
      <PageTitle name="Premium admin" />
      <div className={styles.premiumAdmin}>
        <div className={styles.premiumAdmin__gate}>{content}</div>
      </div>
    </>
  )

  if (!isConnected) return gate(<p>Connect your wallet to continue.</p>)
  if (!isAdmin) return gate(<p>You do not have permission to access this page.</p>)
  if (!adminPass.unlocked) {
    return gate(
      <>
        <p>Sign once with the admin wallet to open this page. The pass lasts 8 hours in this tab.</p>
        <button type="button" className={styles.premiumAdmin__primary} onClick={adminPass.unlock} disabled={adminPass.signing}>
          {adminPass.signing ? 'Signing…' : 'Sign to continue'}
        </button>
        {adminPass.error && <p className={styles.premiumAdmin__error}>{adminPass.error}</p>}
      </>,
    )
  }

  const orders = data?.orders ?? []
  const comps = data?.comps ?? []

  return (
    <>
      <PageTitle name="Premium admin" />
      <div className={styles.premiumAdmin}>
        <p className={styles.premiumAdmin__lead}>
          Premium is paid in the coin of any Hup mainnet, sent straight to the treasury and checked onchain by the server. Set prices,
          credit time and settle payments here. Every change asks the admin wallet for a signature. <Link href="/premium">Open Premium</Link>
        </p>

        {error && <p className={styles.premiumAdmin__error}>{error.message}</p>}
        {!data && !error && <ContentSpinner />}

        {data && (
          <>
            {!data.treasury && (
              <p className={styles.premiumAdmin__error}>
                No treasury is set, so premium is not on sale. Set PREMIUM_TREASURY_ADDRESS (or DECORATIONS_TREASURY_ADDRESS) on the server.
              </p>
            )}

            <section className={styles.premiumAdmin__stats} aria-label="Summary">
              <Stat label="Premium now" value={data.totals.subscribers} />
              <Stat label="New in 24h" value={data.totals.newToday} />
              <Stat label="Paid orders" value={data.totals.paidOrders} />
              <Stat label="Revenue" value={usd.format(data.totals.revenueUsd)} />
              <Stat label="Complimentary" value={data.totals.comps} />
            </section>

            {data.treasury && (
              <p className={styles.premiumAdmin__muted}>
                Payments go to <span title={data.treasury}>{data.treasury}</span> on every network.
              </p>
            )}

            <section className={styles.premiumAdmin__section} aria-labelledby="premiumAdminPrices">
              <h2 id="premiumAdminPrices" className={styles.premiumAdmin__subtitle}>
                Prices
              </h2>
              <p className={styles.premiumAdmin__muted}>
                In US dollars. Each quote converts the price into the buyer’s chosen coin at that moment.
              </p>
              <ul className={styles.premiumAdmin__list}>
                {(data.plans ?? []).map((plan) => (
                  <PriceRow key={plan.planId} plan={plan} busy={busy} act={act} />
                ))}
              </ul>
              {!data.plans?.length && <p className={styles.premiumAdmin__muted}>No price list. Apply deploy/migrations/20261118-premium-offchain.sql.</p>}
            </section>

            <GrantForm busy={busy} act={act} />

            <CompSection comps={comps} busy={busy} act={act} />

            <section className={styles.premiumAdmin__section} aria-labelledby="premiumAdminOrders">
              <h2 id="premiumAdminOrders" className={styles.premiumAdmin__subtitle}>
                Orders <span className={styles.premiumAdmin__muted}>latest {orders.length}</span>
              </h2>
              <p className={styles.premiumAdmin__muted}>
                Unpaid orders include buyers who paid but left before it confirmed. Paste their transaction to check it onchain and add their time.
              </p>
              {orders.length ? (
                <ul className={styles.premiumAdmin__list}>
                  {orders.map((order) => (
                    <OrderRow key={order.id} order={order} busy={busy} act={act} />
                  ))}
                </ul>
              ) : (
                <p className={styles.premiumAdmin__muted}>No orders yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}

function PriceRow({ plan, busy, act }) {
  const [price, setPrice] = useState(String(plan.priceUsd))
  const [enabled, setEnabled] = useState(plan.enabled)
  const key = `price:${plan.planId}`
  const value = Number(price)
  const valid = Number.isFinite(value) && value >= PREMIUM_MIN_PRICE_USD && value <= PREMIUM_MAX_PRICE_USD
  const changed = value !== plan.priceUsd || enabled !== plan.enabled
  const name = PLAN_LABELS[plan.planId]?.name ?? `Plan ${plan.planId}`

  return (
    <li className={styles.premiumAdmin__row}>
      <form
        className={styles.premiumAdmin__grant}
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && changed) act(key, { action: 'price', planId: plan.planId, priceUsd: value, enabled }, `${name} price saved`)
        }}
      >
        <div className={styles.premiumAdmin__info}>
          <strong>{name}</strong>
          <span className={styles.premiumAdmin__muted}>{durationLabel(plan.duration)}</span>
        </div>
        <label className={styles.premiumAdmin__field}>
          <span>Price (USD)</span>
          <input type="number" min={PREMIUM_MIN_PRICE_USD} max={PREMIUM_MAX_PRICE_USD} step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} />
        </label>
        <label className={styles.premiumAdmin__check}>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          On sale
        </label>
        <button type="submit" className={styles.premiumAdmin__primary} disabled={!valid || !changed || Boolean(busy)}>
          {busy === key ? <Spinner size={16} label="Saving" /> : 'Save'}
        </button>
      </form>
    </li>
  )
}

function GrantForm({ busy, act }) {
  const [account, setAccount] = useState('')
  const [days, setDays] = useState('30')
  const daysNumber = Number(days)
  const valid = isEvmAddress(account.trim()) && Number.isInteger(daysNumber) && daysNumber >= 1 && daysNumber <= PREMIUM_MAX_GRANT_DAYS

  const submit = async (event) => {
    event.preventDefault()
    if (!valid) return
    const done = await act('grant', { action: 'grant', account: account.trim(), days: daysNumber }, `${daysNumber} days added to ${shortAddress(account.trim())}`)
    if (done) setAccount('')
  }

  return (
    <section className={styles.premiumAdmin__section} aria-labelledby="premiumAdminGrant">
      <h2 id="premiumAdminGrant" className={styles.premiumAdmin__subtitle}>
        Credit time
      </h2>
      <form className={styles.premiumAdmin__grant} onSubmit={submit}>
        <label className={clsx(styles.premiumAdmin__field, styles['premiumAdmin__field--wide'])}>
          <span>Wallet</span>
          <input value={account} onChange={(event) => setAccount(event.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" />
        </label>
        <label className={styles.premiumAdmin__field}>
          <span>Days</span>
          <input type="number" min={1} max={PREMIUM_MAX_GRANT_DAYS} value={days} onChange={(event) => setDays(event.target.value)} />
        </label>
        <button type="submit" className={styles.premiumAdmin__primary} disabled={!valid || Boolean(busy)}>
          {busy === 'grant' ? <Spinner size={16} label="Crediting" /> : 'Credit'}
        </button>
      </form>
      <p className={styles.premiumAdmin__muted}>Added on top of whatever the wallet already holds, the same as a purchase.</p>
    </section>
  )
}

function CompSection({ comps, busy, act }) {
  const [account, setAccount] = useState('')
  const valid = isEvmAddress(account.trim())

  const submit = async (event) => {
    event.preventDefault()
    if (!valid) return
    const done = await act('comp', { action: 'comp', account: account.trim(), complimentary: true }, `${shortAddress(account.trim())} has complimentary premium`)
    if (done) setAccount('')
  }

  return (
    <section className={styles.premiumAdmin__section} aria-labelledby="premiumAdminComps">
      <h2 id="premiumAdminComps" className={styles.premiumAdmin__subtitle}>
        Complimentary <span className={styles.premiumAdmin__muted}>{comps.length}</span>
      </h2>
      <form className={styles.premiumAdmin__grant} onSubmit={submit}>
        <label className={clsx(styles.premiumAdmin__field, styles['premiumAdmin__field--wide'])}>
          <span>Wallet</span>
          <input value={account} onChange={(event) => setAccount(event.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" />
        </label>
        <button type="submit" className={styles.premiumAdmin__primary} disabled={!valid || Boolean(busy)}>
          {busy === 'comp' ? <Spinner size={16} label="Giving" /> : 'Give'}
        </button>
      </form>
      <p className={styles.premiumAdmin__muted}>Premium with no end date, for Hupsters and partners. Taking it back leaves any paid time alone.</p>
      {comps.length > 0 && (
        <ul className={styles.premiumAdmin__list}>
          {comps.map((comp) => {
            const key = `uncomp:${comp.account}:${comp.networkId}`
            return (
              <li key={`${comp.account}:${comp.networkId}`} className={styles.premiumAdmin__row}>
                <div className={styles.premiumAdmin__main}>
                  <div className={styles.premiumAdmin__info}>
                    <strong>
                      <Link href={`/${comp.account}`}>{shortAddress(comp.account)}</Link>
                    </strong>
                    <span className={styles.premiumAdmin__muted}>
                      {comp.offchain ? 'Given offchain' : `Set on the old ${resolveChain(comp.networkId)?.name ?? comp.networkId} contract`}
                    </span>
                  </div>
                  {comp.offchain ? (
                    <div className={styles.premiumAdmin__actions}>
                      <button
                        type="button"
                        className={styles.premiumAdmin__danger}
                        disabled={Boolean(busy)}
                        onClick={() => act(key, { action: 'comp', account: comp.account, complimentary: false }, `${shortAddress(comp.account)} is no longer complimentary`)}
                      >
                        {busy === key ? <Spinner size={14} label="Revoking" /> : 'Take back'}
                      </button>
                    </div>
                  ) : (
                    <span className={styles.premiumAdmin__badge}>Onchain</span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function OrderRow({ order, busy, act }) {
  const [txHash, setTxHash] = useState('')
  const key = `confirm:${order.id}`
  const validHash = TX_HASH_RE.test(txHash.trim())
  const gift = order.recipient !== order.buyer

  return (
    <li className={styles.premiumAdmin__row}>
      <div className={styles.premiumAdmin__main}>
        <span className={styles.premiumAdmin__tag}>{PLAN_LABELS[order.planId]?.short ?? order.planId}</span>
        <div className={styles.premiumAdmin__info}>
          <strong>
            {coin.format(order.amount)} {order.symbol}{' '}
            <span className={styles.premiumAdmin__muted}>
              on {order.network} · {usd.format(order.priceUsd)}
            </span>
          </strong>
          <span className={styles.premiumAdmin__muted}>
            <Link href={`/${order.buyer}`}>{shortAddress(order.buyer)}</Link>
            {gift && (
              <>
                {' '}
                gifting <Link href={`/${order.recipient}`}>{shortAddress(order.recipient)}</Link>
              </>
            )}{' '}
            · {when.format(new Date(order.createdAt * 1000))}
            {order.txHash && (
              <>
                {' '}
                · <span title={order.txHash}>tx {shortAddress(order.txHash)}</span>
              </>
            )}
          </span>
        </div>
        <span className={clsx(styles.premiumAdmin__badge, styles[`premiumAdmin__badge--${order.status}`])}>{ORDER_LABEL[order.status] ?? order.status}</span>
      </div>
      {order.status === 'open' && (
        <form
          className={styles.premiumAdmin__confirm}
          onSubmit={async (event) => {
            event.preventDefault()
            if (!validHash) return
            const done = await act(key, { action: 'confirm', orderId: order.id, txHash: txHash.trim() }, 'Payment checked: premium added')
            if (done) setTxHash('')
          }}
        >
          <input value={txHash} onChange={(event) => setTxHash(event.target.value)} placeholder="Paste the buyer's transaction hash (0x…)" spellCheck={false} />
          <button type="submit" disabled={!validHash || Boolean(busy)}>
            {busy === key ? <Spinner size={14} label="Checking" /> : 'Confirm'}
          </button>
        </form>
      )}
    </li>
  )
}

const Stat = ({ label, value }) => (
  <div className={styles.premiumAdmin__stat}>
    <span className={styles.premiumAdmin__muted}>{label}</span>
    <strong>{value}</strong>
  </div>
)
