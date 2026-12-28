'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR, { useSWRConfig } from 'swr'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { CaretDownIcon, HeartIcon } from '@phosphor-icons/react'
import { useConnection } from 'wagmi'
import { isSolanaNetworkId } from '@/config/solana'
import { useSolanaWalletStore } from '@/stores/useSolanaWalletStore'
import { getLikeOverride, useSidebarStore } from '@/stores/useSidebarStore'
import { useBlockedUsers } from '@/hooks/useBlockedUsers'
import useMediaQuery from '@/hooks/useMediaQuery'
import { useProfile } from '@/hooks/useProfile'
import { normalizeAddress, sameAddress, shortAddress } from '@/lib/address'
import { fetchLikes, likesUrl, likeStateKey, unlessSending } from '@/lib/likeState'
import { profilePath } from '@/lib/username'
import Avatar from './ui/Avatar'
import styles from './MediaLikes.module.scss'

const EMPTY = []
const MAX_LIKERS = 3
const DISPLAY_MS = 3200

function useRecentLikes(post, visible) {
  const { address } = useConnection()
  const solanaAddress = useSolanaWalletStore((state) => state.address)
  const viewer = isSolanaNetworkId(post.network_id) ? solanaAddress : address
  const override = useSidebarStore((state) => getLikeOverride(state.likeOverrides, viewer, post.network_id, post.id))
  const { isBlocked } = useBlockedUsers()
  const { mutate } = useSWRConfig()

  // The heart below gets the total of the same answer, so a face never stands beside an older number
  const loadLikers = async (url) => {
    const { likers, state } = await fetchLikes(url)
    mutate(likeStateKey(post, viewer), unlessSending(state), { revalidate: false })
    return likers
  }

  const { data = EMPTY } = useSWR(visible ? likesUrl(post, viewer, MAX_LIKERS) : null, loadLikers, {
    keepPreviousData: true,
    dedupingInterval: 10_000,
    refreshInterval: visible ? 20_000 : 0,
    errorRetryCount: 2,
  })

  // Bridge indexing lag only for a confirmed transaction. The unsent basket is private.
  const pending = override?.liked &&
    (data.length < MAX_LIKERS || override.at >= data.at(-1).liked_ts * 1000) &&
    !data.some((row) => sameAddress(row.wallet_address, viewer))
  const { profile } = useProfile(pending && visible ? viewer : null)
  return useMemo(() => {
    const rows = data.filter(({ wallet_address }) =>
      wallet_address && !isBlocked(wallet_address) && !(override?.liked === false && sameAddress(wallet_address, viewer))
    )
    if (pending) {
      rows.unshift({
        wallet_address: viewer,
        username: profile?.username,
        profile_image: profile?.profileImage,
        display_name: profile?.name || 'You',
        liked_ts: Math.floor(override.at / 1000),
      })
    }
    return rows.slice(0, MAX_LIKERS).map((row) => ({
      id: normalizeAddress(row.wallet_address),
      at: row.liked_ts,
      name: row.username || row.display_name?.trim() || shortAddress(row.wallet_address),
      href: profilePath(row.wallet_address, row.username),
      image: row.profile_image,
    }))
  }, [data, isBlocked, override, pending, profile, viewer])
}

// Keep the remaining sequence across viewport exits and refreshes. An unlike may
// expose an older fourth person, who belongs in the stack but shouldn't animate.
function useLikeSequence(people, playing) {
  const [sequence, setSequence] = useState({ previous: EMPTY, queue: [] })
  const { previous, queue } = sequence
  if (previous !== people) {
    const fresh = people.filter((person) =>
      !previous.some((old) => old.id === person.id) && (!previous.length || person.at >= previous[0].at)
    )
    const remaining = queue.filter((id) => people.some((person) => person.id === id))
    setSequence({ previous: people, queue: [...fresh.map((person) => person.id), ...remaining] })
  }

  const current = queue[0]
  useEffect(() => {
    if (!playing || !current) return
    const timer = setTimeout(() => {
      setSequence((state) => ({ ...state, queue: state.queue.filter((id) => id !== current) }))
    }, DISPLAY_MS)
    return () => clearTimeout(timer)
  }, [playing, current])

  return people.find((person) => person.id === current)
}

export default function MediaLikes({ post, paused, raised, reserveRight, onPointerEnter }) {
  const anchor = useRef(null)
  const [visible, setVisible] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const motion = useMediaQuery('(prefers-reduced-motion: no-preference)')

  useEffect(() => {
    let inView = false
    const sync = () => setVisible(inView && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      sync()
    })
    observer.observe(anchor.current)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  const active = visible && !paused
  const people = useRecentLikes(post, active)
  const animate = motion && !collapsed
  const next = useLikeSequence(people, active && animate && !hovered && !focused)
  const current = animate ? next : null
  const Pill = motion ? Rise : 'div'

  return (
    <div
      ref={anchor}
      className={clsx(styles.mediaLikes, raised && styles['mediaLikes--raised'], reserveRight && styles['mediaLikes--inset'])}
      data-counter=""
      data-no-drag=""
      onClick={(event) => event.stopPropagation()}
      onPointerEnter={(event) => {
        onPointerEnter()
        if (event.pointerType === 'mouse') setHovered(true)
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      {people.length > 0 && (
        <Pill
          key={current?.id || 'stack'}
          className={clsx(styles.mediaLikes__pill, !current && styles['mediaLikes__pill--stack'])}
        >
          {(current ? [current] : people).map((person) => (
            <Link
              key={person.id}
              href={person.href}
              prefetch={false}
              className={styles.mediaLikes__person}
              aria-label={`${person.name} liked this. Open profile`}
            >
              <Avatar className={styles.mediaLikes__avatar} size={26} src={person.image} address={person.id} alt="" />
              {current && (
                <>
                  <bdi className={styles.mediaLikes__name}>{person.name}</bdi>
                  <span className={styles.mediaLikes__label}>liked this</span>
                </>
              )}
            </Link>
          ))}
          <HeartIcon className={styles.mediaLikes__heart} weight="fill" size={16} aria-hidden="true" />
          {current && (
            <button
              type="button"
              className={styles.mediaLikes__collapse}
              aria-label="Collapse recent likes"
              onClick={() => setCollapsed(true)}
            >
              <CaretDownIcon size={13} weight="bold" />
            </button>
          )}
        </Pill>
      )}
    </div>
  )
}
