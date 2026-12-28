'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { ArrowUpRightIcon, PlayIcon } from '@phosphor-icons/react'
import AppIcon, { appHueStyle, appIconUrl } from '@/components/apps/AppIcon'
import Profile from '@/components/Profile'
import { profileFallbackFromRow } from '@/hooks/useProfile'
import { appHost, appPath, UNCATEGORIZED_ID } from '@/lib/apps'
import styles from './AppCard.module.scss'

/** What an app is and where it transacts: "Games · LUKSO". */
export const appKind = (app) => [app.category.id !== UNCATEGORIZED_ID && app.category.name, app.network.name].filter(Boolean).join(' · ')

/**
 * App Card
 * One app in the directory. Its name is the link and covers the whole card, so a tap anywhere
 * opens the app's page; the maker and an outside address are links of their own above it.
 * @param {object} props.app
 * @param {boolean} [props.featured] Adds the band of the app's own colours that the top row wears.
 */
export default function AppCard({ app, featured = false }) {
  const art = featured ? appIconUrl(app.logo) : null

  return (
    <article className={clsx(styles.card, featured && styles['card--featured'])}>
      {featured && (
        <span className={clsx(styles.card__band, !art && styles['card__band--plain'])} style={art ? undefined : appHueStyle(app.name)} aria-hidden="true">
          {art && <img src={art} alt="" />}
        </span>
      )}

      <div className={styles.card__head}>
        <AppIcon name={app.name} logo={app.logo} size={featured ? 64 : 52} className={styles.card__icon} />
        <div className={styles.card__title}>
          <h3>
            <Link href={appPath(app.id)} className={styles.card__link}>
              {app.name}
            </Link>
          </h3>
          <p>{appKind(app)}</p>
        </div>
      </div>

      <p className={styles.card__text}>{app.description}</p>

      <div className={styles.card__foot}>
        <span className={styles.card__maker}>
          {app.owner && <Profile creator={app.owner} variant="nameOnly" fallback={profileFallbackFromRow(app.ownerRow)} />}
        </span>
        {app.embeddable ? (
          <span className={styles.card__runs}>
            <PlayIcon size={11} weight="fill" aria-hidden="true" />
            Runs in Hup
          </span>
        ) : (
          app.url && (
            <a className={styles.card__visit} href={app.url} target="_blank" rel="noopener noreferrer nofollow ugc" title="Opens in a new tab">
              <span>{appHost(app.url)}</span>
              <ArrowUpRightIcon size={12} weight="bold" aria-hidden="true" />
            </a>
          )
        )}
      </div>
    </article>
  )
}
