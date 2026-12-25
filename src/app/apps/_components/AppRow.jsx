'use client'

import Link from 'next/link'
import { ArrowUpRightIcon } from '@phosphor-icons/react'
import AppIcon from '@/components/apps/AppIcon'
import { appHost, appPath } from '@/lib/apps'
import { appKind } from './AppCard'
import styles from './AppRow.module.scss'

/**
 * App Row
 * A listing as someone who looks after it sees it: its address in full view, then whatever the
 * list it sits in can do about it.
 * @param {object} props.app
 * @param {React.ReactNode} [props.status] Beside the name.
 * @param {React.ReactNode} [props.children] Under the address: a description, a maker, a note.
 * @param {React.ReactNode} props.actions
 */
export default function AppRow({ app, status, children, actions }) {
  return (
    <li className={styles.row}>
      <AppIcon name={app.name} logo={app.logo} size={48} />
      <div className={styles.row__body}>
        <div className={styles.row__title}>
          {app.hidden ? <strong>{app.name}</strong> : <Link href={appPath(app.id)}>{app.name}</Link>}
          {status}
        </div>
        <p className={styles.row__where}>
          <span>{appKind(app)}</span>
          {app.url && (
            <a href={app.url} target="_blank" rel="noopener noreferrer nofollow ugc" title={app.url}>
              {appHost(app.url)}
              <ArrowUpRightIcon size={12} weight="bold" aria-hidden="true" />
            </a>
          )}
        </p>
        {children}
      </div>
      <div className={styles.row__actions}>{actions}</div>
    </li>
  )
}
