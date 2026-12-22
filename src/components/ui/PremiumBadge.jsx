'use client'

import clsx from 'clsx'
import Image from 'next/image'
import styles from './PremiumBadge.module.scss'
import { nameBadgePixels } from '@/components/ui/nameBadgeSize'
import NativePopover from './NativePopover'
import { ROLE_IDS, ROLES } from '@/lib/roles'
import Link from 'next/link'

export default function PremiumBadge({ premium, roles, interactive = false, size = 'sm', className }) {
  const role = ROLES[ROLE_IDS.find((id) => roles?.includes(id))]
  if (!role && !premium?.premium) return null

  const { label, color, description } = role ?? {
    label: 'HUP Premium', color: 'blue', description: 'Active HUP Premium membership',
  }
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
