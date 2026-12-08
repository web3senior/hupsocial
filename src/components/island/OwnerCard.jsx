'use client'

/**
 * @file components/island/OwnerCard.jsx
 * @description Whose island this is, opened by tapping an owned island's sign or its owner in the
 * island pill: the owner's profile (picture, name, and the Universal Profile mark when they have
 * one, all from the shared Profile), their wallet address and profile link to copy, a QR code of
 * either, a way to their full profile, and a tip in LYX (IslandTipDialog) for an island you like.
 */

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useConnection } from 'wagmi'
import { getAddress, isAddress } from 'viem'
import { ArrowSquareOutIcon, HandCoinsIcon, XIcon } from '@phosphor-icons/react'
import { useProfile } from '@/hooks/useProfile'
import { sameAddress } from '@/lib/address'
import { profilePath } from '@/lib/username'
import Profile from '@/components/Profile'
import CopyButton from '@/components/ui/CopyButton'
import NativeDialog from '@/components/ui/NativeDialog'
import QrCode from '@/components/ui/QrCode'
import SegmentedControl from '@/components/ui/SegmentedControl'
import IslandTipDialog from './IslandTipDialog'
import styles from './OwnerCard.module.scss'

const QR_OPTIONS = [
  { value: 'profile', label: 'Profile' },
  { value: 'wallet', label: 'Wallet' },
]

/** The card's body, for one owner: mounted while the card shows them, so it starts on the profile code. */
function OwnerDetails({ owner, island, onClose, onTip }) {
  const { profile } = useProfile(owner)
  const { address } = useConnection()
  const [qr, setQr] = useState('profile')
  // Checksummed, so a copied or scanned address reads the way wallets print it
  const wallet = isAddress(owner, { strict: false }) ? getAddress(owner) : owner
  const path = profilePath(wallet, profile?.username)
  // Shown with the site in front, as it pastes; the card only renders in the browser, after a tap
  const link = `${window.location.host}${path}`
  return (
    <>
      <header className={styles.card__head}>
        <Profile creator={owner} variant="fullWithoutTime" size={48} hoverCard={false} fingerprint={false} />
        <button type="button" className={styles.card__close} onClick={onClose} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>
      {island && <p className={styles.card__island}>Owner of {island}</p>}

      <dl className={styles.card__rows}>
        <div className={styles.card__row}>
          <dt>Wallet</dt>
          <dd>
            <code className={styles.card__value}>{wallet}</code>
            <CopyButton value={wallet} title="Copy wallet address" copiedTitle="Address copied" variant="chip" label="Copy" />
          </dd>
        </div>
        <div className={styles.card__row}>
          <dt>Profile</dt>
          <dd>
            <span className={styles.card__value}>{link}</span>
            <CopyButton value={path} title="Copy profile link" copiedTitle="Link copied" variant="chip" label="Copy" />
          </dd>
        </div>
      </dl>

      <div className={styles.card__qr}>
        <SegmentedControl options={QR_OPTIONS} value={qr} onChange={setQr} label="QR code for" as="tabs" size="sm" />
        <QrCode value={qr === 'wallet' ? wallet : path} label={qr === 'wallet' ? 'QR code of their wallet address' : 'QR code of their profile link'} size={168} />
      </div>

      <div className={styles.card__actions}>
        {!sameAddress(address, owner) && (
          <button type="button" className={styles.card__tip} onClick={onTip}>
            <HandCoinsIcon size={16} weight="bold" aria-hidden="true" />
            Tip
          </button>
        )}
        <Link href={path} className={styles.card__open} target="_blank" rel="noopener noreferrer">
          View full profile
          <ArrowSquareOutIcon size={16} weight="bold" aria-hidden="true" />
        </Link>
      </div>
    </>
  )
}

/**
 * @param {{ owner: { wallet: string, island?: string }|null, onTipped?: () => void, onExited: () => void }} props
 * `owner` opens the card; the parent keeps it until `onExited`, so the card fades out whole.
 * `island` is the island's name, shown under the profile. `onTipped` runs once a tip is confirmed.
 */
export default function OwnerCard({ owner, onTipped, onExited }) {
  const dialogRef = useRef(null)
  // The wallet being tipped, while the tip dialog is open over the card
  const [tipping, setTipping] = useState(null)

  useEffect(() => {
    if (owner) dialogRef.current?.open()
  }, [owner])

  const close = () => dialogRef.current?.close()

  return (
    <>
      <NativeDialog ref={dialogRef} lightDismiss className={styles.card} aria-label="Island owner" onExited={onExited}>
        {owner && <OwnerDetails key={owner.wallet} owner={owner.wallet} island={owner.island} onClose={close} onTip={() => setTipping(owner.wallet)} />}
      </NativeDialog>
      {tipping && <IslandTipDialog recipient={tipping} onTipped={onTipped} onClose={() => setTipping(null)} />}
    </>
  )
}
