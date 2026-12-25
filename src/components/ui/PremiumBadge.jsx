'use client'

import clsx from 'clsx'
import Image from 'next/image'
import styles from './PremiumBadge.module.scss'
import { nameBadgePixels } from '@/components/ui/nameBadgeSize'
import NativePopover from './NativePopover'
import { badgeFor } from '@/lib/roles'
import Link from 'next/link'

export default function PremiumBadge({ premium, roles, interactive = false, size = 'sm', className }) {
  const badge = badgeFor({ roles, premium })
  if (!badge) return null

  const { label, color, description } = badge
  const pixels = nameBadgePixels(size)
  const mark = (
    <Image
      unoptimized
      className={clsx(styles.premiumBadge, className)}
      src={`/icons/${color}-checkmark.svg`}
      alt={label}
      width={pixels}
      height={pixels}
      title={description}
    />
  )
  if (!interactive) return mark

  return (
    <NativePopover
      className={styles.premiumBadge__panel}
      trigger={<button className={styles.premiumBadge__trigger} onClick={(event) => event.stopPropagation()}>{mark}</button>}
    >
      <strong>{label}</strong>
      <p>{description}</p>
      <Link href="/patrons#checkmarks" onClick={(event) => event.stopPropagation()}>Learn more</Link>
    </NativePopover>
  )
}
