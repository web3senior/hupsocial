'use client'

import Link from 'next/link'
import clsx from 'clsx'
import Avatar from '@/components/ui/Avatar'
import { Identicon } from '@/components/ui/UniversalIdentity/Identicon'
import { DEFAULT_USERNAME, useProfile } from '@/hooks/useProfile'
import { shortAddress } from '@/lib/address'
import { isDefaultPfp } from '@/lib/pfp'
import { profilePath } from '@/lib/username'
import styles from './CoinProfile.module.scss'

/** A wallet's own name, or its short address when it has none (the hook's `new-user` placeholder). */
const nameOf = (profile, address) => profile?.fullName || (profile?.name && profile.name !== DEFAULT_USERNAME ? profile.name : null) || shortAddress(address)

/**
 * A wallet's face: its profile picture, or its identicon when it has none (or before the profile
 * loads), so wallets without a profile still look apart from each other.
 */
function WalletFace({ address, profile, size, title }) {
  const image = profile?.profileImage
  if (!image || isDefaultPfp(image)) return <Identicon address={address} size={size} className={styles.avatar} />
  return <Avatar src={image} size={size} className={styles.avatar} title={title} address={address} />
}

/**
 * A wallet on the coin pages, as Hup knows it: its profile picture (or identicon) and name (or
 * short address), linking to its Hup profile. `variant` 'imageOnly' shows the face alone; `size`
 * 0 shows the name alone.
 * @param {Object} props
 * @param {string} props.address
 * @param {'name'|'imageOnly'} [props.variant]
 * @param {number} [props.size] Face width in px.
 * @param {string} [props.className]
 */
export default function CoinProfile({ address, variant = 'name', size = 24, className }) {
  const { profile } = useProfile(address || null)
  if (!address) return null

  const name = nameOf(profile, address)
  const face = size > 0 ? <WalletFace address={address} profile={profile} size={size} title={variant === 'imageOnly' ? name : undefined} /> : null

  return (
    <Link
      href={profilePath(address, profile?.username)}
      className={clsx(styles.profile, className)}
      title={variant === 'imageOnly' ? undefined : address}
      aria-label={variant === 'imageOnly' ? name : undefined}
    >
      {face}
      {variant !== 'imageOnly' && <span className={styles.profile__name}>{name}</span>}
    </Link>
  )
}

/** The face alone, without a link, for comment rows that link the name instead. */
export function Face({ wallet, size = 32 }) {
  const { profile } = useProfile(wallet || null)
  if (!wallet) return null
  return <WalletFace address={wallet} profile={profile} size={size} />
}
