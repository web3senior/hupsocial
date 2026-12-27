'use client'

import { createContext, useContext } from 'react'
import { MUSIC_SPOTS, SONG_ORDERS, useMine, useMusicRefresh } from '@/hooks/useMusic'
import { useUnfinishedOrders, useUnfinishedSpots } from '@/hooks/useSpots'
import { mayAdd } from '@/lib/music/allowance'

const Offer = createContext(null)

/** What became of a paid song, in words. */
export const saySong = ({ songId, title, problem }) =>
  songId ? `${title ? `“${title}”` : 'Your song'} is being made.` : problem ? `${problem}. Your song is paid, so you can start it from the form without paying again.` : 'Your song is paid.'

/**
 * Tells the page what people can make here (readMusicOffer), or null while that is for the admin only. It also
 * finishes payments that an earlier visit left before Hup had seen them.
 */
export default function MusicDoor({ offer, children }) {
  const refresh = useMusicRefresh()
  useUnfinishedSpots(MUSIC_SPOTS, refresh)
  useUnfinishedOrders(SONG_ORDERS, saySong, refresh)
  return <Offer value={offer}>{children}</Offer>
}

export const useMusicOffer = () => useContext(Offer)

/** Whether to invite this person to add songs. Where the door is shut, the admin's wallet still has the key. */
export const useMayAdd = () => {
  const offer = useMusicOffer()
  const { allowance } = useMine()
  return Boolean(offer || (allowance && mayAdd(allowance)))
}
