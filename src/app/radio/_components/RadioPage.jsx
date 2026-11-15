'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { RadioIcon } from '@phosphor-icons/react'
import { RADIO_GRACE_SECONDS } from '@/config/radio'
import { sameAddress } from '@/lib/address'
import { toRelativeTimestamp } from '@/lib/dateHelper'
import { formatTrackDuration, freqLabel, parseFreq } from '@/lib/radio/shared'
import { confirmRadioOrder, forgetPendingOrder, readPendingOrders } from '@/lib/radio/client'
import { useRadioDial, useRadioStation } from '@/hooks/useRadio'
import { useRadioStore } from '@/stores/useRadioStore'
import { toast } from '@/components/NextToast'
import { ContentSpinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import RadioSet from '@/components/radio/RadioSet'
import BuyFrequencyDialog from './BuyFrequencyDialog'
import RadioTipDialog from './RadioTipDialog'
import StationPanel from './StationPanel'
import styles from './RadioPage.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const coin = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
const formatDay = (unixSeconds) => day.format(new Date(unixSeconds * 1000))

/** The badge for a held station's state, worded for listeners. */
const stationBadge = (station) => {
  if (station.takenDown) return { label: 'Taken down', tone: 'muted' }
  if (station.status === 'grace') return { label: 'Renewal due', tone: 'warning' }
  if (station.onAir) return { label: 'On air', tone: 'live' }
  return { label: 'Off air', tone: 'muted' }
}

function TipsList({ tips }) {
  if (!tips.length) return <p className={styles.page__muted}>No tips yet. Be the first to support this station.</p>
  return (
    <ul className={styles.tips}>
      {tips.map((tip) => (
        <li key={tip.id} className={styles.tips__item}>
          <div className={styles.tips__line}>
            <Profile creator={tip.tipper} variant="fullWithoutTime" size={28} showAddress={false} />
            <time className={styles.page__muted} dateTime={new Date(tip.createdAt * 1000).toISOString()}>
              {toRelativeTimestamp(tip.createdAt)}
            </time>
          </div>
          <span className={styles.tips__amount}>
            {coin.format(Number(tip.amount))} {tip.symbol}
            {tip.usdValue !== null && <span className={styles.page__muted}> · {usd.format(tip.usdValue)}</span>}
          </span>
          {tip.message && <p className={styles.tips__message}>{tip.message}</p>}
        </li>
      ))}
    </ul>
  )
}

/**
 * Hup Radio: the receiver, then the tuned frequency — free to own, or a station to listen to,
 * tip and (for its owner) manage — then the stations on air and the wallet's own frequencies.
 */
export default function RadioPage() {
  const searchParams = useSearchParams()
  const { address } = useConnection()
  const freq = useRadioStore((state) => state.freq)
  const setFreq = useRadioStore((state) => state.setFreq)
  const setPowered = useRadioStore((state) => state.setPowered)
  const bumpRevision = useRadioStore((state) => state.bumpRevision)

  const { dial } = useRadioDial(address)
  const { data, isLoading } = useRadioStation(freq)
  const [dialog, setDialog] = useState(null)
  const [pendingOrders, setPendingOrders] = useState([])
  const [confirmingOrder, setConfirmingOrder] = useState(null)
  const [paymentError, setPaymentError] = useState(null)

  const stations = dial?.stations ?? []
  const station = data?.freq === freq ? data.station : null
  const tracks = data?.freq === freq ? data.tracks : []
  const isMine = Boolean(station && sameAddress(station.owner, address))
  const priceUsd = dial?.priceUsd ?? data?.priceUsd ?? null
  const onAir = stations.filter((item) => item.onAir)

  // A shared link (/radio?f=99.9) tunes straight to its frequency
  useEffect(() => {
    const linked = parseFreq(searchParams.get('f'))
    if (linked !== null) setFreq(linked)
  }, [searchParams, setFreq])

  // Retry transfers with a known hash. Orders interrupted in the wallet need a hash first.
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(async () => {
      const pending = readPendingOrders()
      setPendingOrders(pending)
      for (const order of pending.filter((item) => item.txHash)) {
        if (cancelled) return
        setConfirmingOrder(order.orderId)
        const result = await confirmRadioOrder(order)
        if (cancelled) return
        if (result.ok) {
          toast(`${freqLabel(order.freq)} FM payment confirmed`, 'success')
          bumpRevision()
        } else if (!result.retry) {
          toast(result.error || 'A frequency purchase could not be confirmed', 'error')
        }
        setPendingOrders(readPendingOrders())
        setConfirmingOrder(null)
      }
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [bumpRevision])

  const closePurchase = () => {
    setDialog(null)
    setPendingOrders(readPendingOrders())
  }

  const finishPayment = async (event, order) => {
    event.preventDefault()
    if (confirmingOrder) return
    const txHash = order.txHash || new FormData(event.currentTarget).get('txHash')
    setPaymentError(null)
    setConfirmingOrder(order.orderId)
    const result = await confirmRadioOrder({ ...order, txHash }, { keepOnError: !order.txHash })
    if (result.ok) {
      toast(`${freqLabel(order.freq)} FM payment confirmed`, 'success')
      bumpRevision()
    } else {
      const message = result.error || 'Could not confirm the payment. Try again.'
      setPaymentError({ orderId: order.orderId, message })
      if (order.txHash && !result.retry) toast(message, 'error')
    }
    setPendingOrders(readPendingOrders())
    setConfirmingOrder(null)
  }

  const hasPendingPayment = pendingOrders.some((order) => order.freq === freq)
  const tuneTo = (value) => {
    setFreq(value)
    setPowered(true)
  }

  const canTip = Boolean(station && !isMine && station.status === 'active')
  const badge = station ? stationBadge(station) : null

  return (
    <div className={styles.page__layout}>
      <RadioSet stations={stations} onTip={canTip ? () => setDialog('tip') : null} />

      {pendingOrders.map((order) => (
        <form
          key={order.orderId}
          className={clsx(styles.card, styles.payment)}
          method="post"
          action="/api/v1/radio/orders/confirm"
          aria-labelledby={`payment-${order.orderId}`}
          onSubmit={(event) => finishPayment(event, order)}
        >
          <h2 id={`payment-${order.orderId}`}>Finish your payment</h2>
          <p className={styles.page__muted}>
            {freqLabel(order.freq)} FM{order.chainName && ` · ${order.chainName}`}
            {order.txHash ? ' · Transfer submitted' : ' · Copy the transaction hash from your wallet activity.'}
          </p>
          {!order.txHash && (
            <div className={styles.payment__field}>
              <label htmlFor={`transaction-${order.orderId}`}>Transaction hash (required)</label>
              <input
                id={`transaction-${order.orderId}`}
                name="txHash"
                className={styles.payment__input}
                pattern="0x[0-9a-fA-F]{64}"
                title="Enter a 66-character transaction hash starting with 0x"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
            </div>
          )}
          <div className={styles.card__actions}>
            <button type="submit" className={styles.button} disabled={Boolean(confirmingOrder)}>
              {confirmingOrder === order.orderId ? 'Confirming…' : 'Confirm payment'}
            </button>
            {!order.txHash && (
              <button
                type="button"
                className={clsx(styles.button, styles['button--ghost'])}
                disabled={Boolean(confirmingOrder)}
                onClick={() => {
                  forgetPendingOrder(order.orderId)
                  setPendingOrders(readPendingOrders())
                }}
              >
                I canceled in my wallet
              </button>
            )}
          </div>
          <div role="status">{paymentError?.orderId === order.orderId && paymentError.message}</div>
        </form>
      ))}

      <section className={styles.card} aria-label={`${freqLabel(freq)} FM`}>
        {isLoading && data?.freq !== freq ? (
          <ContentSpinner />
        ) : station ? (
          <>
            <header className={styles.card__header}>
              {station.logoUrl && <img className={styles.card__logo} src={station.logoUrl} alt="" />}
              <div className={styles.card__title}>
                <h2>{station.name || `${freqLabel(freq)} FM`}</h2>
                <span className={clsx(styles.badge, styles[`badge--${badge.tone}`])}>{badge.label}</span>
              </div>
              <span className={styles.page__muted}>{freqLabel(freq)} FM</span>
            </header>

            <Profile creator={station.owner} variant="fullWithoutTime" />
            {station.description && <p className={styles.card__description}>{station.description}</p>}

            <dl className={styles.card__facts}>
              <div>
                <dt>Playlist</dt>
                <dd>
                  {tracks.length} track{tracks.length === 1 ? '' : 's'} · {formatTrackDuration(station.totalDurationMs)}
                </dd>
              </div>
              <div>
                <dt>{station.status === 'grace' ? 'Expired' : 'Held until'}</dt>
                <dd>{formatDay(station.expiresAt)}</dd>
              </div>
            </dl>

            {isMine && station.status === 'grace' && (
              <p className={styles.card__warning}>
                Your year has ended. Renew by {formatDay(station.expiresAt + RADIO_GRACE_SECONDS)} or {freqLabel(freq)} FM becomes free for anyone to buy.
              </p>
            )}

            <div className={styles.card__actions}>
              {isMine ? (
                <>
                  <button type="button" className={styles.button} onClick={() => setDialog('manage')}>
                    Manage station
                  </button>
                  <button type="button" className={clsx(styles.button, styles['button--ghost'])} onClick={() => setDialog('renew')} disabled={!priceUsd || hasPendingPayment}>
                    Renew a year{priceUsd ? ` · ${usd.format(priceUsd)}` : ''}
                  </button>
                </>
              ) : (
                canTip && (
                  <button type="button" className={styles.button} onClick={() => setDialog('tip')}>
                    Tip the owner
                  </button>
                )
              )}
              {!station.onAir && !isMine && station.status === 'active' && <span className={styles.page__muted}>Nothing playing right now.</span>}
            </div>

            <div className={styles.card__tips}>
              <h3>Tips</h3>
              <TipsList tips={data?.tips ?? []} />
            </div>
          </>
        ) : (
          <div className={styles.card__free}>
            <RadioIcon size={32} weight="duotone" />
            <h2>{freqLabel(freq)} FM is free</h2>
            <p className={styles.page__muted}>
              Own it for {priceUsd ? usd.format(priceUsd) : '…'} a year, paid in the native coin of any supported network. Upload your audio and everyone who tunes in hears
              it live.
            </p>
            <button type="button" className={styles.button} onClick={() => setDialog('buy')} disabled={!priceUsd || hasPendingPayment}>
              Own {freqLabel(freq)} FM
            </button>
          </div>
        )}
      </section>

      {dial?.mine?.length > 0 && (
        <section className={styles.list} aria-labelledby="radioMine">
          <h2 id="radioMine">Your frequencies</h2>
          <div className={styles.list__grid}>
            {dial.mine.map((item) => (
              <button key={item.freq} type="button" className={clsx(styles.chip, item.freq === freq && styles['chip--active'])} onClick={() => setFreq(item.freq)}>
                <span className={styles.chip__freq}>{item.label}</span>
                <span className={styles.chip__name}>{item.name || 'Unnamed'}</span>
                <span className={styles.page__muted}>{item.status === 'grace' ? 'Renewal due' : `Until ${formatDay(item.expiresAt)}`}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className={styles.list} aria-labelledby="radioOnAir">
        <h2 id="radioOnAir">On air now</h2>
        {onAir.length ? (
          <div className={styles.list__grid}>
            {onAir.map((item) => (
              <button key={item.freq} type="button" className={clsx(styles.chip, item.freq === freq && styles['chip--active'])} onClick={() => tuneTo(item.freq)}>
                <span className={styles.chip__top}>
                  <span className={styles.chip__freq}>{item.label}</span>
                  {item.logoUrl && <img className={styles.chip__logo} src={item.logoUrl} alt="" />}
                </span>
                <span className={styles.chip__name}>{item.name || `${item.label} FM`}</span>
                <span className={styles.page__muted}>{formatTrackDuration(item.totalDurationMs)} on rotation</span>
              </button>
            ))}
          </div>
        ) : (
          <p className={styles.page__muted}>No stations are on air yet. Every frequency on the dial is up for grabs.</p>
        )}
      </section>

      {dialog === 'buy' && <BuyFrequencyDialog freq={freq} priceUsd={priceUsd} onClose={closePurchase} />}
      {dialog === 'renew' && <BuyFrequencyDialog freq={freq} priceUsd={priceUsd} renewal onClose={closePurchase} />}
      {dialog === 'tip' && station && <RadioTipDialog freq={freq} station={station} onClose={() => setDialog(null)} />}
      {dialog === 'manage' && station && <StationPanel freq={freq} station={station} tracks={tracks} onClose={() => setDialog(null)} />}
    </div>
  )
}
