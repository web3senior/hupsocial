'use client'

/**
 * @file components/SpotSheet.jsx
 * @description The window that sells a spot in a Featured row, for an app (FeatureAppDialog) or a song
 * (FeatureSong). hooks/useSpots.js has the rest of it.
 */

import { forwardRef } from 'react'
import CoinSheet from '@/components/CoinSheet'
import { toast } from '@/components/NextToast'
import { SPOT } from '@/config/spots'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import { spotDay, useSpotOffer } from '@/hooks/useSpots'

/**
 * `ref.open()` opens it.
 * @param {Object} props
 * @param {Object} props.spots From createSpots().
 * @param {{ body: Object, name: string, art: React.ReactNode, featuredUntil: number | null } | null} props.subject
 *   What the spot is for: what tells the server, its name, its picture, and the end of the spot it has, if any.
 * @param {Object} [props.pick] As CoinSheet takes it.
 * @param {string | null} props.wallet The connected one, which has to be the owner's.
 * @param {'app' | 'song'} props.thing
 * @param {string} props.page Whose Featured row it is.
 * @param {string} [props.note] What else to know before paying.
 * @param {() => Promise<void> | void} props.onBought
 * @param {() => void} [props.onExited]
 * @param {string} [props.className]
 */
const SpotSheet = forwardRef(function SpotSheet({ spots, subject, wallet, thing, page, note, onBought, ...sheet }, ref) {
  return (
    <CoinSheet
      ref={ref}
      {...sheet}
      title={`Feature your ${thing}`}
      label={`Feature ${subject?.name ?? `your ${thing}`}`}
      thing={
        subject && {
          name: subject.name,
          art: subject.art,
          line: subject.featuredUntil ? `Featured until ${spotDay(subject.featuredUntil)}. This adds ${SPOT.days} days.` : `At the top of ${page} for ${SPOT.days} days`,
        }
      }
      priceUsd={SPOT.priceUsd}
      offer={useSpotOffer(spots)}
      wallet={wallet}
      getQuote={(chainId) => stocksRequest(spots.url, null, { method: 'POST', body: JSON.stringify({ ...subject.body, buyer: wallet, chainId }) })}
      orders={spots.orders}
      note={`One payment. Nothing renews by itself.${note ? ` ${note}` : ''}`}
      onPaid={async (paid) => {
        if (!paid) return toast(`Payment sent. Your ${thing} moves up once Hup has seen it, at the latest when you open ${page} again.`, 'info')
        toast(`${subject.name} is featured until ${spotDay(paid.featuredUntil)}`, 'success')
        await onBought()
      }}
    />
  )
})

export default SpotSheet
