/* @file app/admin/radio/page.jsx */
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
import { formatTrackDuration, freqLabel, parseFreq, radioAdminMessage } from '@/lib/radio/shared'
import useAdminPass from '../_components/useAdminPass'
import styles from './page.module.scss'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const ADMIN_KEY = '/api/v1/admin/radio'
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })
const coin = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
const megabytes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const toMb = (bytes) => `${megabytes.format(bytes / (1024 * 1024))} MB`

const STATUS_LABEL = { active: 'Held', grace: 'Grace', free: 'Lapsed' }
const ORDER_LABEL = { open: 'Unpaid', paid: 'Paid', refund: 'Refund due' }

/**
 * The admin's Hup Radio desk: give a frequency to a wallet, look after every station (another
 * year, take down, revoke), and settle orders — a buyer whose payment went through but whose page
 * was closed before it confirmed is put right by pasting the transaction. Reads need the admin
 * pass; every change is signed by the admin wallet.
 */
export default function RadioAdminPage() {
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
      const signature = await signMessageAsync({ message: radioAdminMessage({ ...fields, nonce }) })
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
      <PageTitle name="Radio admin" />
      <div className={styles.radioAdmin}>
        <div className={styles.radioAdmin__gate}>{content}</div>
      </div>
    </>
  )

  if (!isConnected) return gate(<p>Connect your wallet to continue.</p>)
  if (!isAdmin) return gate(<p>You do not have permission to access this page.</p>)
  if (!adminPass.unlocked) {
    return gate(
      <>
        <p>Sign once with the admin wallet to open this page. The pass lasts 8 hours in this tab.</p>
        <button type="button" className={styles.radioAdmin__primary} onClick={adminPass.unlock} disabled={adminPass.signing}>
          {adminPass.signing ? 'Signing…' : 'Sign to continue'}
        </button>
        {adminPass.error && <p className={styles.radioAdmin__error}>{adminPass.error}</p>}
      </>,
    )
  }

  const stations = data?.stations ?? []
  const orders = data?.orders ?? []
  const held = stations.filter((station) => station.status !== 'free')

  return (
    <>
      <PageTitle name="Radio admin" />
      <div className={styles.radioAdmin}>
        <p className={styles.radioAdmin__lead}>
          Give frequencies to wallets, look after stations, and settle payments. Every change asks the admin wallet for a signature.{' '}
          <Link href="/radio">Open Hup Radio</Link>
        </p>

        {error && <p className={styles.radioAdmin__error}>{error.message}</p>}
        {!data && !error && <ContentSpinner />}

        {data && (
          <>
            <section className={styles.radioAdmin__stats} aria-label="Summary">
              <Stat label="Held" value={`${held.length} / 201`} />
              <Stat label="On air" value={stations.filter((station) => station.onAir).length} />
              <Stat label="Paid orders" value={data.totals.paidOrders} />
              <Stat label="Revenue" value={usd.format(data.totals.revenueUsd)} />
              <Stat label="Refunds due" value={data.totals.refundsDue} warn={data.totals.refundsDue > 0} />
            </section>

            <GrantForm busy={busy} onGrant={(fields) => act('grant', { action: 'grant', ...fields }, `${freqLabel(fields.freq)} FM given to ${shortAddress(fields.owner)}`)} />

            <section className={styles.radioAdmin__section} aria-labelledby="radioAdminStations">
              <h2 id="radioAdminStations" className={styles.radioAdmin__subtitle}>
                Stations <span className={styles.radioAdmin__muted}>{stations.length}</span>
              </h2>
              {stations.length ? (
                <ul className={styles.radioAdmin__list}>
                  {stations.map((station) => (
                    <StationRow key={station.freq} station={station} busy={busy} act={act} />
                  ))}
                </ul>
              ) : (
                <p className={styles.radioAdmin__muted}>No frequency has been bought or given yet.</p>
              )}
            </section>

            <section className={styles.radioAdmin__section} aria-labelledby="radioAdminOrders">
              <h2 id="radioAdminOrders" className={styles.radioAdmin__subtitle}>
                Orders <span className={styles.radioAdmin__muted}>latest {orders.length}</span>
              </h2>
              <p className={styles.radioAdmin__muted}>
                Unpaid orders include buyers who paid but left before it confirmed: paste their transaction to check it onchain and give them the frequency.
              </p>
              {orders.length ? (
                <ul className={styles.radioAdmin__list}>
                  {orders.map((order) => (
                    <OrderRow key={order.id} order={order} busy={busy} act={act} />
                  ))}
                </ul>
              ) : (
                <p className={styles.radioAdmin__muted}>No orders yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}

function GrantForm({ busy, onGrant }) {
  const [freq, setFreq] = useState('')
  const [owner, setOwner] = useState('')
  const [years, setYears] = useState('1')

  const parsed = parseFreq(freq)
  const yearsNumber = Number(years)
  const valid = parsed !== null && isEvmAddress(owner.trim()) && Number.isInteger(yearsNumber) && yearsNumber >= 1 && yearsNumber <= 10

  const submit = async (event) => {
    event.preventDefault()
    if (!valid) return
    const done = await onGrant({ freq: parsed, owner: owner.trim(), years: yearsNumber })
    if (done) {
      setFreq('')
      setOwner('')
      setYears('1')
    }
  }

  return (
    <section className={styles.radioAdmin__section} aria-labelledby="radioAdminGrant">
      <h2 id="radioAdminGrant" className={styles.radioAdmin__subtitle}>
        Give a frequency
      </h2>
      <form className={styles.radioAdmin__grant} onSubmit={submit}>
        <label className={styles.radioAdmin__field}>
          <span>Frequency</span>
          <input value={freq} onChange={(event) => setFreq(event.target.value)} placeholder="99.9" inputMode="decimal" autoComplete="off" />
        </label>
        <label className={clsx(styles.radioAdmin__field, styles['radioAdmin__field--wide'])}>
          <span>Owner wallet</span>
          <input value={owner} onChange={(event) => setOwner(event.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" />
        </label>
        <label className={styles.radioAdmin__field}>
          <span>Years</span>
          <input type="number" min={1} max={10} value={years} onChange={(event) => setYears(event.target.value)} />
        </label>
        <button type="submit" className={styles.radioAdmin__primary} disabled={!valid || Boolean(busy)}>
          {busy === 'grant' ? <Spinner size={16} label="Giving" /> : 'Give'}
        </button>
      </form>
      <p className={styles.radioAdmin__muted}>
        {parsed !== null ? `${freqLabel(parsed)} FM` : 'Any frequency from 88.0 to 108.0'}. A frequency someone else holds moves to this wallet with a fresh station; the same
        wallet gets the years added to what it has left.
      </p>
    </section>
  )
}

function StationRow({ station, busy, act }) {
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const key = (name) => `${name}:${station.freq}`
  const label = `${station.label} FM`

  return (
    <li className={styles.radioAdmin__row}>
      <div className={styles.radioAdmin__main}>
        <span className={styles.radioAdmin__freq}>{station.label}</span>
        <div className={styles.radioAdmin__info}>
          <strong>{station.name || 'Unnamed station'}</strong>
          <span className={styles.radioAdmin__muted}>
            <Link href={`/${station.owner}`}>{shortAddress(station.owner)}</Link> · {station.status === 'free' ? 'lapsed' : 'until'} {day.format(new Date(station.expiresAt * 1000))} ·{' '}
            {station.trackCount} track{station.trackCount === 1 ? '' : 's'}
          </span>
        </div>
        <span className={clsx(styles.radioAdmin__badge, styles[`radioAdmin__badge--${station.takenDown ? 'down' : station.onAir ? 'live' : station.status}`])}>
          {station.takenDown ? 'Taken down' : station.onAir ? 'On air' : STATUS_LABEL[station.status]}
        </span>
      </div>
      <div className={styles.radioAdmin__actions}>
        <button type="button" disabled={Boolean(busy)} onClick={() => act(key('extend'), { action: 'extend', freq: station.freq, days: 365 }, `${label}: one more year`)}>
          {busy === key('extend') ? <Spinner size={14} label="Extending" /> : '+1 year'}
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() =>
            act(key('takedown'), { action: 'takedown', freq: station.freq, takenDown: !station.takenDown }, station.takenDown ? `${label} restored` : `${label} taken off air`)
          }
        >
          {busy === key('takedown') ? <Spinner size={14} label="Saving" /> : station.takenDown ? 'Restore' : 'Take down'}
        </button>
        {confirmRevoke ? (
          <>
            <button
              type="button"
              className={styles['radioAdmin__danger']}
              disabled={Boolean(busy)}
              onClick={async () => {
                await act(key('revoke'), { action: 'revoke', freq: station.freq }, `${label} is free again`)
                setConfirmRevoke(false)
              }}
            >
              {busy === key('revoke') ? <Spinner size={14} label="Revoking" /> : 'Revoke and delete files'}
            </button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmRevoke(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmRevoke(true)}>
            Revoke
          </button>
        )}
      </div>
      <StationTracks tracks={station.tracks ?? []} />
    </li>
  )
}

/** A station's playlist, folded away until opened: what each track is and a player to hear it. */
function StationTracks({ tracks }) {
  if (!tracks.length) return null
  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0)
  const totalBytes = tracks.reduce((sum, track) => sum + track.sizeBytes, 0)

  return (
    <details className={styles.radioAdmin__tracks}>
      <summary className={styles['radioAdmin__tracks-summary']}>
        Tracks{' '}
        <span className={styles.radioAdmin__muted}>
          {tracks.length} · {formatTrackDuration(totalMs)} · {toMb(totalBytes)}
        </span>
      </summary>
      <ol className={styles['radioAdmin__tracks-list']}>
        {tracks.map((track) => (
          <li key={track.id} className={styles.radioAdmin__track}>
            <span className={styles['radioAdmin__track-cover']}>{track.coverUrl && <img src={track.coverUrl} alt="" loading="lazy" />}</span>
            <div className={styles['radioAdmin__track-info']}>
              <strong>{track.title}</strong>
              <span className={styles.radioAdmin__muted}>
                {formatTrackDuration(track.durationMs)} · {toMb(track.sizeBytes)} · added {day.format(new Date(track.addedAt * 1000))} ·{' '}
                <a href={track.url} target="_blank" rel="noreferrer">
                  Open file
                </a>
              </span>
            </div>
            <audio className={styles['radioAdmin__track-player']} src={track.url} controls preload="none" />
          </li>
        ))}
      </ol>
    </details>
  )
}

function OrderRow({ order, busy, act }) {
  const [txHash, setTxHash] = useState('')
  const key = `confirm:${order.id}`
  const validHash = TX_HASH_RE.test(txHash.trim())

  return (
    <li className={clsx(styles.radioAdmin__row, order.status === 'refund' && styles['radioAdmin__row--warn'])}>
      <div className={styles.radioAdmin__main}>
        <span className={styles.radioAdmin__freq}>{order.label}</span>
        <div className={styles.radioAdmin__info}>
          <strong>
            {coin.format(Number(order.amount))} {order.symbol} <span className={styles.radioAdmin__muted}>on {order.network} · {usd.format(order.priceUsd)}</span>
          </strong>
          <span className={styles.radioAdmin__muted}>
            <Link href={`/${order.buyer}`}>{shortAddress(order.buyer)}</Link> · {when.format(new Date(order.createdAt * 1000))}
            {order.txHash && (
              <>
                {' '}
                · <span title={order.txHash}>tx {shortAddress(order.txHash)}</span>
              </>
            )}
          </span>
        </div>
        <span className={clsx(styles.radioAdmin__badge, styles[`radioAdmin__badge--${order.status}`])}>{ORDER_LABEL[order.status] ?? order.status}</span>
      </div>
      {order.status === 'open' && (
        <form
          className={styles.radioAdmin__confirm}
          onSubmit={async (event) => {
            event.preventDefault()
            if (!validHash) return
            const done = await act(key, { action: 'confirm', orderId: order.id, txHash: txHash.trim() }, `Payment checked: ${order.label} FM given`)
            if (done) setTxHash('')
          }}
        >
          <input value={txHash} onChange={(event) => setTxHash(event.target.value)} placeholder="Paste the buyer's transaction hash (0x…)" spellCheck={false} />
          <button type="submit" disabled={!validHash || Boolean(busy)}>
            {busy === key ? <Spinner size={14} label="Checking" /> : 'Confirm'}
          </button>
        </form>
      )}
      {order.status === 'refund' && (
        <p className={styles.radioAdmin__muted}>Paid after someone else took the frequency. Send the buyer {coin.format(Number(order.amount))} {order.symbol} back on {order.network}.</p>
      )}
    </li>
  )
}

const Stat = ({ label, value, warn = false }) => (
  <div className={clsx(styles.radioAdmin__stat, warn && styles['radioAdmin__stat--warn'])}>
    <span className={styles.radioAdmin__muted}>{label}</span>
    <strong>{value}</strong>
  </div>
)
