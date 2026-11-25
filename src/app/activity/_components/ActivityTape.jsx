'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { getChainIconUrl } from '@/lib/chains'
import { toRelativeTimestamp } from '@/lib/dateHelper'
import Profile from '@/components/Profile'
import { amountOf, getKindMeta, hrefOf } from './activityModel'
import styles from './ActivityTape.module.scss'

/**
 * The same feed at one line per action — a trading tape. No previews, no thumbnails, no receipts:
 * time, verb, actor, value, chain, in fixed columns so the eye can run down any of them. The block
 * height only gets a column on wide screens, where it costs nobody the line.
 */
export default function ActivityTape({ rows, newUids }) {
  return (
    // A list, not a table: the rows had no cells, and a row that was also a link broke the
    // table structure a screen reader expects
    <div className={styles.tape} role="list" aria-label="Activity tape">
      {rows.map((row) => (
        <TapeRow key={row.uid} row={row} isNew={newUids.has(row.uid)} />
      ))}
    </div>
  )
}

function TapeRow({ row, isNew }) {
  const router = useRouter()
  const meta = getKindMeta(row.kind)
  const Icon = meta.icon
  const href = hrefOf(row)
  const amount = amountOf(row)
  const chainIcon = getChainIconUrl(row.network_id)
  const isFollowSubject = !amount && row.kind === 'follow' && Boolean(row.subject)
  const value = amount || subjectOf(row)
  const valueHref = value && (row.entity_type === 'post' || row.kind === 'follow') ? href : null

  return (
    <div
      className={clsx(styles.tape__row, href && styles['tape__row--clickable'], isNew && styles['tape__row--enter'])}
      data-tone={meta.tone}
      role="listitem"
      onClick={() => href && router.push(href)}
    >
      <span className={styles.tape__time}>{toRelativeTimestamp(row.ts)}</span>
      <span className={styles.tape__block} data-network={row.network_id ?? undefined}>
        {row.block_number === null ? '—' : `#${row.block_number}`}
      </span>
      <span className={styles.tape__icon} title={meta.label}>
        <Icon size={14} weight={meta.weight || 'regular'} aria-hidden="true" />
      </span>
      {/* The verb is the row's real link: Tab reaches it, Enter opens it, new tabs work */}
      {href ? (
        <Link href={href} className={clsx(styles.tape__verb, styles['tape__verb--link'])} onClick={(event) => event.stopPropagation()}>
          {meta.label}
        </Link>
      ) : (
        <span className={styles.tape__verb}>{meta.label}</span>
      )}
      <span className={styles.tape__actor}>
        {row.actor && <TapeProfile address={row.actor} />}
      </span>
      {/* A follow's value is a person, so it gets the same profile chip as the actor rather than
          a bare address — most followed wallets have a Hup profile */}
      {isFollowSubject ? (
        <span className={styles.tape__value}>
          <TapeProfile address={row.subject} />
        </span>
      ) : valueHref ? (
        <Link href={valueHref} className={clsx(styles.tape__value, styles.tape__link)} onClick={(event) => event.stopPropagation()}>
          {value}
        </Link>
      ) : (
        <span className={styles.tape__value}>{value}</span>
      )}
      <span className={styles.tape__chain} title={row.network_name}>
        {chainIcon && <img src={chainIcon} alt="" width={12} height={12} loading="lazy" />}
        <span className={styles['tape__chain-name']}>{row.network_name}</span>
      </span>
    </div>
  )
}

/** The shared byline at tape height: a small face and the account's name, hover card included. */
function TapeProfile({ address }) {
  return <Profile creator={address} variant="compact" size={16} fingerprint={false} minimal badgeSize="xs" className={styles.tape__profile} />
}

/** Rows that move no value still have a subject worth a column: a pair, a market, a person. */
function subjectOf(row) {
  if (row.kind === 'swap') return `${row.meta?.token_in_symbol || '?'} → ${row.meta?.token_out_symbol || '?'}`
  if (row.entity_type === 'drop') return row.meta?.name || 'a drop'
  if (row.entity_type === 'poll') return row.meta?.question || 'a poll'
  if (row.entity_type === 'post' && row.entity_id) return 'a post'
  return ''
}
