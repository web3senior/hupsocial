'use client'

/**
 * @file components/island/IslandAds.jsx
 * @description The beach billboard's card, opened by tapping the billboard (AdBoard):
 *   This week   the ad running now, its title and link (opened in a new tab)
 *   Advertise   book one to four of the coming weeks: upload a 2:1 picture, give it a title and an
 *               optional https:// link, pay the total like an island (lib/islandClient's buyIsland,
 *               kind 'ad'). Hup reviews every ad before it shows, and refunds one it turns down
 *   Your ads    what you've booked and where each stands
 * Mounted only while open (useIslandAdsStore), so every opening starts with an empty form.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { useConfig, useConnection } from 'wagmi'
import { ArrowSquareOutIcon, ImageSquareIcon, MegaphoneIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { AD_IMAGE_HINT, AD_IMAGE_MAX_BYTES, AD_LINK_MAX, AD_TITLE_MAX, MAX_AD_WEEKS, weekRange } from '@/config/islandAds'
import { useIslandAds } from '@/hooks/useHupIsland'
import { openConnect } from '@/lib/connectDialog'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { buyIsland, declined, islandError } from '@/lib/islandClient'
import { normalizeIpfsUri, resolveIPFSImageUrl } from '@/lib/storageHelper'
import { useIslandAdsStore } from '@/stores/useIslandAdsStore'
import PayWith from './PayWith'
import usePayChain from './usePayChain'
import styles from './IslandAds.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const STATUS = { review: 'In review', approved: 'Approved', rejected: 'Not approved' }

/** "Dec 14 – 20": a week's Monday to its Sunday. */
const weekLabel = (id) => {
  const range = weekRange(id)
  return range ? dayFormat.formatRange(new Date(range.start), new Date(range.end - 86_400_000)) : id
}

const hostOf = (link) => {
  try {
    return new URL(link).hostname.replace(/^www\./, '')
  } catch {
    return link
  }
}

export default function IslandAds() {
  const open = useIslandAdsStore((state) => state.open)
  const hide = useIslandAdsStore((state) => state.hide)
  return open ? <AdsCard onExited={hide} /> : null
}

function AdsCard({ onExited }) {
  const dialogRef = useRef(null)
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { board, refresh } = useIslandAds(address)
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [weeks, setWeeks] = useState([])
  const [image, setImage] = useState(null)
  const [preview, setPreview] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    dialogRef.current?.open()
  }, [])
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  const weekUsd = board?.weekUsd ?? 0
  const taken = new Set(board?.taken ?? [])
  const total = weekUsd * weeks.length
  const ad = board?.ad ?? null
  const mine = board?.mine ?? []
  const ready = Boolean(board?.ready)
  const canPay = ready && image && title.trim().length >= 2 && weeks.length > 0 && !busy && !uploading

  const toggleWeek = (week) =>
    setWeeks((current) => {
      if (current.includes(week)) return current.filter((item) => item !== week)
      if (current.length >= MAX_AD_WEEKS) {
        toast(`Up to ${MAX_AD_WEEKS} weeks at a time`, 'info')
        return current
      }
      return [...current, week].sort()
    })

  const pickPicture = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return toast('Choose a picture (PNG, JPG or WebP)', 'error')
    if (file.size > AD_IMAGE_MAX_BYTES) return toast('That picture is over 5 MB', 'error')
    setPreview(URL.createObjectURL(file))
    setImage(null)
    setUploading(true)
    try {
      const uploaded = await uploadFileToIPFS(file, { address })
      if (!uploaded) throw new Error('The upload failed')
      setImage(normalizeIpfsUri(uploaded))
    } catch (error) {
      setPreview(null)
      toast(error.message || 'The upload failed', 'error')
    } finally {
      setUploading(false)
    }
  }

  const pay = async () => {
    if (!address) return openConnect()
    setBusy('Saving…')
    try {
      const response = await fetch('/api/v1/islands/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ buyer: address, title, image, link, weeks }),
      })
      const saved = await response.json().catch(() => null)
      if (!saved?.success) throw new Error(saved?.error || 'Could not save the ad')
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'ad', items: [String(saved.data.id)], onStep: setBusy })
      toast(result ? 'Paid! Your ad is in review. It goes up once Hup approves it.' : 'Payment sent. Your ad will be in review shortly.', 'success')
      setTitle('')
      setLink('')
      setWeeks([])
      setImage(null)
      setPreview(null)
      await refresh()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
      await refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.ads} aria-label="Beach billboard" onExited={onExited}>
      <header className={styles.ads__head}>
        <MegaphoneIcon size={20} weight="bold" aria-hidden="true" />
        <div className={styles.ads__title}>
          <strong>Beach billboard</strong>
          <span className={styles.ads__muted}>One ad a week, seen by everyone arriving on Hup Island</span>
        </div>
        <button type="button" className={styles.ads__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>

      {ad && (
        <section className={styles.ads__running}>
          <span className={styles.ads__label}>This week</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- IPFS through Hup's own proxy, sized there */}
          <img className={styles.ads__picture} src={resolveIPFSImageUrl(ad.image, { width: 800, still: true })} alt={ad.title} />
          <strong>{ad.title}</strong>
          {ad.link && (
            <a className={styles.ads__visit} href={ad.link} target="_blank" rel="noopener noreferrer sponsored">
              Visit {hostOf(ad.link)} <ArrowSquareOutIcon size={14} weight="bold" aria-hidden="true" />
            </a>
          )}
        </section>
      )}

      <section className={styles.ads__book}>
        <span className={styles.ads__label}>Advertise here · {usd.format(weekUsd)} a week</span>
        {!ready ? (
          <p className={styles.ads__muted}>Booking opens soon.</p>
        ) : (
          <>
            <p className={styles.ads__muted}>Hup reviews every ad before it shows. If yours isn&apos;t approved, you get your payment back.</p>
            <label className={clsx(styles.ads__drop, preview && styles['ads__drop--filled'])}>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickPicture} disabled={uploading || Boolean(busy)} className={styles.ads__file} />
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file
                <img className={styles.ads__picture} src={preview} alt="Your ad's picture" />
              ) : (
                <span className={styles.ads__hint}>
                  <ImageSquareIcon size={22} weight="bold" aria-hidden="true" />
                  Upload a picture · {AD_IMAGE_HINT}
                </span>
              )}
              {uploading && (
                <span className={styles.ads__uploading}>
                  <Spinner size={14} label="Uploading" /> Uploading…
                </span>
              )}
            </label>
            <input className={styles.ads__input} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={AD_TITLE_MAX} placeholder="Title (shown under the picture)" aria-label="Title" />
            <input className={styles.ads__input} value={link} onChange={(event) => setLink(event.target.value)} maxLength={AD_LINK_MAX} placeholder="Link, optional (https://…)" aria-label="Link" inputMode="url" spellCheck={false} />
            <div className={styles.ads__weeks} role="group" aria-label={`Weeks, up to ${MAX_AD_WEEKS}`}>
              {(board?.weeks ?? []).map((week) => {
                const booked = taken.has(week)
                const chosen = weeks.includes(week)
                return (
                  <button key={week} type="button" className={clsx(styles.ads__week, chosen && styles['ads__week--on'])} disabled={booked || Boolean(busy)} aria-pressed={chosen} onClick={() => toggleWeek(week)}>
                    {weekLabel(week)}
                    {booked && <span className={styles.ads__taken}>booked</span>}
                  </button>
                )
              })}
            </div>
            <p className={styles.ads__muted}>Weeks run Monday to Sunday, UTC.</p>
            <PayWith className={styles.ads__coin} />
            <button type="button" className={styles.ads__pay} disabled={address ? !canPay : false} onClick={pay}>
              {busy ? (
                <>
                  <Spinner size={14} label={busy} /> {busy}
                </>
              ) : !address ? (
                'Connect your wallet'
              ) : weeks.length ? (
                `Pay ${usd.format(total)} for ${weeks.length} ${weeks.length === 1 ? 'week' : 'weeks'}`
              ) : (
                'Choose your weeks'
              )}
            </button>
          </>
        )}
      </section>

      {mine.length > 0 && (
        <section className={styles.ads__mine}>
          <span className={styles.ads__label}>Your ads</span>
          <ul className={styles.ads__list}>
            {mine.map((item) => (
              <li key={item.id} className={styles.ads__row}>
                <div className={styles['ads__row-text']}>
                  <strong>{item.title}</strong>
                  <span className={styles.ads__muted}>{item.weeks.map(weekLabel).join(' · ')}</span>
                  {item.status === 'rejected' && item.note && <span className={styles.ads__muted}>{item.note}</span>}
                </div>
                <span className={clsx(styles.ads__status, styles[`ads__status--${item.status}`])}>{item.status === 'rejected' && item.refundTx ? 'Refunded' : STATUS[item.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </IslandSheet>
  )
}
