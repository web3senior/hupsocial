'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRightIcon, CaretDownIcon, NotePencilIcon, ShieldCheckIcon, WarningIcon } from '@phosphor-icons/react'
import AppIcon from '@/components/apps/AppIcon'
import MiniAppEmbed from '@/components/MiniAppEmbed'
import NewPost from '@/components/NewPost'
import Profile from '@/components/Profile'
import CopyButton from '@/components/ui/CopyButton'
import NativePopover from '@/components/ui/NativePopover'
import { useAppsDirectory, useAppsWallet, useMyApps } from '@/hooks/useApps'
import { profileFallbackFromRow } from '@/hooks/useProfile'
import { spotDay } from '@/hooks/useSpots'
import { sameAddress } from '@/lib/address'
import { appHost, appPath } from '@/lib/apps'
import { openConnect } from '@/lib/connectDialog'
import AppButton from '../../_components/AppButton'
import AppCard, { appKind } from '../../_components/AppCard'
import AppFormDialog from '../../_components/AppFormDialog'
import AppOwnerActions from '../../_components/AppOwnerActions'
import AppReviewActions from '../../_components/AppReviewActions'
import AppStatus from '../../_components/AppStatus'
import FeatureAppDialog from '../../_components/FeatureAppDialog'
import styles from './AppDetail.module.scss'

const MORE_APPS = 3

/** What to show next: the same topic first, then whatever else runs inside Hup. */
const moreLike = (app, apps) =>
  apps
    .filter(({ id }) => id !== app.id)
    .sort((a, b) => Number(b.category.id === app.category.id) - Number(a.category.id === app.category.id))
    .slice(0, MORE_APPS)

/**
 * App Detail
 * One app's own page: where it runs, who made it, and a link worth sharing. An app that has been
 * reviewed is played right here; any other sends people to its site and says so plainly.
 * @param {object} props.app The listing as the server read it for this page.
 */
export default function AppDetail({ app }) {
  const router = useRouter()
  const wallet = useAppsWallet()
  const { canReview } = useMyApps(wallet)
  const { apps } = useAppsDirectory()
  const [isPosting, setIsPosting] = useState(false)
  const formRef = useRef(null)
  const featureRef = useRef(null)

  const isOwner = sameAddress(wallet, app.owner)
  const more = moreLike(app, apps)

  return (
    <div className={styles.detail}>
      <header className={styles.detail__head}>
        <AppIcon name={app.name} logo={app.logo} size={80} />
        <div className={styles.detail__title}>
          <h1>{app.name}</h1>
          <p>{appKind(app)}</p>
        </div>
        <div className={styles.detail__actions}>
          {app.embeddable && (
            <AppButton tone="primary" icon={NotePencilIcon} onClick={() => (wallet ? setIsPosting(true) : openConnect())}>
              Post it
            </AppButton>
          )}
          {app.url && (
            <AppButton href={app.url} tone={app.embeddable ? 'plain' : 'primary'} icon={ArrowUpRightIcon}>
              Open site
            </AppButton>
          )}
          <CopyButton value={appPath(app.id)} title="Copy link" size={16} />
        </div>
      </header>

      {(isOwner || canReview) && (
        <section className={styles.manage} aria-label={isOwner ? 'Your listing' : 'Review'}>
          <div className={styles.manage__state}>
            <AppStatus app={app} />
            {app.featuredUntil && <span>Featured until {spotDay(app.featuredUntil)}</span>}
          </div>
          <div className={styles.manage__actions}>
            {isOwner && <AppOwnerActions app={app} onFeature={() => featureRef.current?.open(app)} onEdit={() => formRef.current?.open(app)} />}
            {canReview && (
              <NativePopover
                placement="bottom-end"
                trigger={
                  <AppButton>
                    Review
                    <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
                  </AppButton>
                }
              >
                {({ close }) => (
                  <div className={styles.review}>
                    <AppReviewActions
                      app={app}
                      onDone={() => {
                        close()
                        router.refresh()
                      }}
                    />
                  </div>
                )}
              </NativePopover>
            )}
          </div>
        </section>
      )}

      <div className={styles.detail__columns}>
        <div className={styles.detail__stage}>
          {app.embeddable ? (
            // The maker stands in for the profile a Grid app expects to be hosted on
            <MiniAppEmbed reference={{ appId: app.id }} contextAddress={app.owner} />
          ) : (
            <div className={styles.outside}>
              {!app.reviewedAt && <WarningIcon size={24} aria-hidden="true" />}
              <strong>Opens on its own site</strong>
              <p>
                {app.reviewedAt
                  ? `${app.name} runs at ${appHost(app.url)}, outside Hup.`
                  : 'Hup hasn’t reviewed this app yet. Check the address before you connect a wallet or sign anything there.'}
              </p>
              {app.url && <code>{appHost(app.url)}</code>}
            </div>
          )}
        </div>

        <aside className={styles.about}>
          {app.description && <p className={styles.about__text}>{app.description}</p>}

          <dl>
            {app.owner && (
              <div>
                <dt>Made by</dt>
                <dd>
                  <Profile creator={app.owner} variant="fullWithoutTime" fallback={profileFallbackFromRow(app.ownerRow)} />
                </dd>
              </div>
            )}
            {app.embeddable && (
              <div>
                <dt>Review</dt>
                <dd className={styles.about__reviewed}>
                  <ShieldCheckIcon size={16} weight="fill" aria-hidden="true" />
                  Approved to run inside Hup
                </dd>
              </div>
            )}
            {(app.repo || app.links.length > 0) && (
              <div>
                <dt>Links</dt>
                <dd className={styles.about__links}>
                  {[...(app.repo ? [{ name: 'Source code', url: app.repo }] : []), ...app.links].map(({ name, url }) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
                      {name}
                      <ArrowUpRightIcon size={12} weight="bold" aria-hidden="true" />
                    </a>
                  ))}
                </dd>
              </div>
            )}
            {app.tags.length > 0 && (
              <div>
                <dt>Tags</dt>
                <dd>{app.tags.join(', ')}</dd>
              </div>
            )}
          </dl>
        </aside>
      </div>

      {more.length > 0 && (
        <section className={styles.more} aria-labelledby="more-apps">
          <h2 id="more-apps">More apps</h2>
          <ul>
            {more.map((other) => (
              <li key={other.id}>
                <AppCard app={other} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOwner && (
        <>
          <AppFormDialog ref={formRef} onSaved={() => router.refresh()} onRemoved={() => router.push('/apps')} />
          <FeatureAppDialog ref={featureRef} onFeatured={() => router.refresh()} />
        </>
      )}
      {isPosting && <NewPost miniApp={{ appId: app.id }} persistDraft={false} onClose={() => setIsPosting(false)} />}
    </div>
  )
}
