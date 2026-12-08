'use client'

/**
 * @file app/admin/island-seasons/_components/AdsCard.jsx
 * @description The beach billboard for the admin (lib/islandAds.js): the weekly price, every paid
 * ad newest first, and the review. Approve puts an ad up for its weeks; Reject turns one down (or
 * takes a running one off) with a note the advertiser sees, freeing its weeks; a rejected ad is
 * refunded from this wallet in the coin and on the network it was paid with, in one click, which
 * records the transfer.
 */

import { useState } from 'react'
import useSWR from 'swr'
import { formatUnits } from 'viem'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { weekRange } from '@/config/islandAds'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import styles from '../page.module.scss'

const ADS_KEY = '/api/v1/admin/island-ads'
const money = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })
const coin = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const STATUS = { review: 'Waiting for review', approved: 'Approved', rejected: 'Rejected' }

const weekLabel = (id) => {
  const range = weekRange(id)
  return range ? dayFormat.formatRange(new Date(range.start), new Date(range.end - 86_400_000)) : id
}

/** @param {{ adminPass: object, config: object, chain: object|undefined }} props */
export default function AdsCard({ adminPass, config, chain }) {
  const { data, error, mutate } = useSWR(ADS_KEY, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)
  const [price, setPrice] = useState('')
  // The ad whose rejection note is being written, and the note
  const [rejecting, setRejecting] = useState(null)
  const [note, setNote] = useState('')

  const post = async (label, body, done) => {
    setBusy(label)
    try {
      const response = await fetch(ADS_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(done, 'success')
      return true
    } catch (failure) {
      toast(failure.message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  // Sends the ad's payment back from this wallet, on the network it came from, then records it
  const refund = async (ad) => {
    const { networkId, amountWei } = ad.payment
    const network = config.chains.find((item) => item.id === networkId)
    setBusy(`refund${ad.id}`)
    try {
      if (!network) throw new Error(`This wallet setup can't send on network ${networkId}`)
      if (chain?.id !== networkId) await switchChain(config, { chainId: networkId })
      const hash = await sendTransaction(config, { to: ad.buyer, value: BigInt(amountWei), chainId: networkId })
      await waitForTransactionReceipt(config, { chainId: networkId, hash })
      setBusy(null)
      await post(`refund${ad.id}`, { action: 'refunded', id: ad.id, txHash: hash }, 'Refund sent and recorded')
    } catch (failure) {
      toast(failure?.shortMessage || failure?.message || 'The refund did not go through', 'error')
      setBusy(null)
    }
  }

  const amountOf = (ad) => {
    if (!ad.payment) return null
    const network = config.chains.find((item) => item.id === ad.payment.networkId)
    const decimals = network?.nativeCurrency?.decimals ?? 18
    return `${coin.format(Number(formatUnits(BigInt(ad.payment.amountWei), decimals)))} ${network?.nativeCurrency?.symbol ?? ''}`.trim()
  }

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Beach billboard ads</h2>
      <p className={styles.admin__lead}>
        Advertisers book one to four weeks (Monday to Sunday, UTC) on the billboard beside the market board, paying the weekly price per week. Nothing shows until you approve it. Reject one with a note the advertiser sees, then refund it from this wallet.
      </p>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <div className={styles.admin__stats}>
            <div className={styles.admin__stat}>
              <strong>{money.format(data.weekUsd)}</strong>
              <span>a week</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{data.stats.waiting}</strong>
              <span>waiting for review</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{money.format(data.stats.earnedUsd)}</strong>
              <span>from ads (refunds left out)</span>
            </div>
          </div>
          <form
            className={styles.admin__actions}
            style={{ justifyContent: 'flex-start' }}
            onSubmit={async (event) => {
              event.preventDefault()
              if (await post('price', { action: 'price', usd: Number(price) }, 'Weekly price saved')) setPrice('')
            }}
          >
            <input className={styles.admin__input} value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" placeholder={`Weekly price in USD (now ${data.weekUsd})`} aria-label="Weekly price in USD" />
            <button type="submit" className={styles.admin__primary} disabled={Boolean(busy) || !(Number(price) > 0)}>
              {busy === 'price' ? <Spinner size={14} label="Saving" /> : 'Save price'}
            </button>
          </form>
          {!data.ads.length ? (
            <p className={styles.admin__lead}>No ads booked yet.</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                <thead>
                  <tr>
                    <th>Ad</th>
                    <th>Advertiser</th>
                    <th>Weeks</th>
                    <th>Paid</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.ads.map((ad) => {
                    const running = ad.status === 'approved' && ad.weeks.includes(data.week)
                    return (
                      <tr key={ad.id}>
                        <td>
                          {/* eslint-disable-next-line @next/next/no-img-element -- IPFS through Hup's own proxy */}
                          <img src={resolveIPFSImageUrl(ad.image, { width: 320, still: true })} alt="" width={160} height={80} style={{ display: 'block', objectFit: 'cover', borderRadius: 8, marginBottom: 4 }} />
                          <strong>{ad.title}</strong>
                          {ad.link && (
                            <div>
                              <a href={ad.link} target="_blank" rel="noopener noreferrer" className={styles.admin__muted}>
                                {ad.link} ↗
                              </a>
                            </div>
                          )}
                        </td>
                        <td>
                          <Profile creator={ad.buyer} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
                        </td>
                        <td className={styles.admin__muted}>{ad.weeks.map(weekLabel).join(', ')}</td>
                        <td className={styles.admin__muted}>
                          {ad.priceUsd !== null && money.format(ad.priceUsd)}
                          {amountOf(ad) && <div>{amountOf(ad)}</div>}
                          {ad.paidAt && <div>{dateTime.format(ad.paidAt * 1000)}</div>}
                        </td>
                        <td>
                          {STATUS[ad.status]}
                          {running && <span className={styles.admin__chip}>on the board now</span>}
                          {ad.note && <div className={styles.admin__muted}>{ad.note}</div>}
                          {ad.refundTx && <div className={styles.admin__muted}>Refunded</div>}
                        </td>
                        <td className={styles.admin__actions}>
                          {rejecting === ad.id ? (
                            <>
                              <input className={styles.admin__input} value={note} onChange={(event) => setNote(event.target.value)} maxLength={255} placeholder="Why (the advertiser sees this)" aria-label="Reason" />
                              <button
                                type="button"
                                className={styles.admin__primary}
                                disabled={Boolean(busy)}
                                onClick={async () => {
                                  if (await post(`reject${ad.id}`, { action: 'reject', id: ad.id, note }, 'Ad rejected, its weeks are free again')) {
                                    setRejecting(null)
                                    setNote('')
                                  }
                                }}
                              >
                                {busy === `reject${ad.id}` ? <Spinner size={14} label="Rejecting" /> : 'Reject'}
                              </button>
                              <button type="button" className={styles.admin__secondary} onClick={() => setRejecting(null)} disabled={Boolean(busy)}>
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              {ad.status !== 'approved' && !ad.refundTx && (
                                <button type="button" className={styles.admin__primary} disabled={Boolean(busy)} onClick={() => post(`approve${ad.id}`, { action: 'approve', id: ad.id }, 'Ad approved')}>
                                  {busy === `approve${ad.id}` ? <Spinner size={14} label="Approving" /> : 'Approve'}
                                </button>
                              )}
                              {ad.status !== 'rejected' && (
                                <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => { setRejecting(ad.id); setNote('') }}>
                                  {ad.status === 'approved' ? 'Take down' : 'Reject'}
                                </button>
                              )}
                              {ad.status === 'rejected' && !ad.refundTx && ad.payment && (
                                <button type="button" className={styles.admin__primary} disabled={Boolean(busy)} onClick={() => refund(ad)}>
                                  {busy === `refund${ad.id}` ? <Spinner size={14} label="Refunding" /> : `Refund ${amountOf(ad)}`}
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
