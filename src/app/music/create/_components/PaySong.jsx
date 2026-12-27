'use client'

/**
 * @file app/music/create/_components/PaySong.jsx
 * @description The window in which somebody pays for the song they have written. Hup checks the song first, so
 * nobody pays for one it would refuse, and starts it as soon as it sees the payment.
 */

import { useEffect, useRef } from 'react'
import SongCover from '@/components/music/SongCover'
import CoinSheet from '@/components/CoinSheet'
import { modelById } from '@/config/music'
import { SONG_ORDERS, SONG_ORDERS_URL, useMusicSession } from '@/hooks/useMusic'
import { useCoinOffer } from '@/hooks/useSpots'
import styles from '../../_components/FeatureSong.module.scss'

/**
 * @param {Object} props
 * @param {{ artist: Object, values: Object }} props.song What checkSong() accepted, and who sings it.
 * @param {number} props.priceUsd
 * @param {(paid: Object | null) => Promise<void> | void} props.onPaid As CoinSheet has it.
 * @param {(error: Error) => void} props.onRefused Hup said no to the song, and nothing was paid.
 * @param {() => void} props.onExited
 */
export default function PaySong({ song: { artist, values }, priceUsd, onPaid, onRefused, onExited }) {
  const sheet = useRef(null)
  const { wallet, request } = useMusicSession()
  const offer = useCoinOffer(SONG_ORDERS_URL)
  const { name } = modelById(values.model)

  useEffect(() => sheet.current.open(), [])

  return (
    <CoinSheet
      ref={sheet}
      className={styles.sheet}
      title="Pay for your song"
      label={`Pay for ${values.title}`}
      thing={{ name: values.title, art: <SongCover song={{ artist, title: values.title }} className={styles.cover} />, line: `One song, made with ${name}` }}
      priceUsd={priceUsd}
      offer={offer}
      wallet={wallet}
      firstStep="Checking your song"
      getQuote={(chainId) => request(SONG_ORDERS_URL, { method: 'POST', body: { artistId: artist.id, ...values, chainId, priceUsd } })}
      orders={SONG_ORDERS}
      note="One payment for this one song. If making it fails, you do not pay for the next try."
      onPaid={onPaid}
      onRefused={(error) => {
        // Something to change in the song. What concerns the coin or the network stays in the window
        const isAboutSong = [403, 409, 422].includes(error.status) || Boolean(error.problems)
        if (isAboutSong) onRefused(error)
        return isAboutSong
      }}
      onExited={onExited}
    />
  )
}
