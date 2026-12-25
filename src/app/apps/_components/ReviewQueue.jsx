'use client'

import Profile from '@/components/Profile'
import EmptyState from '@/components/ui/EmptyState'
import { profileFallbackFromRow } from '@/hooks/useProfile'
import AppReviewActions from './AppReviewActions'
import AppRow from './AppRow'
import styles from './AppList.module.scss'

/**
 * Review Queue
 * A reviewer's work: apps nobody has looked at, oldest first, and the ones taken out of the
 * directory, which is the only place left to bring one of those back from.
 */
export default function ReviewQueue({ waiting, hidden }) {
  return (
    <>
      <ReviewList title="Waiting" apps={waiting} empty="Nothing is waiting for review." note="Open each app and look at its address before you decide. Once it runs in Hup, it can ask everyone who opens it to sign." />
      {hidden.length > 0 && <ReviewList title="Hidden" apps={hidden} />}
    </>
  )
}

function ReviewList({ title, apps, note, empty }) {
  return (
    <section className={styles.list} aria-label={title}>
      <h2>
        {title} <span>{apps.length}</span>
      </h2>
      {apps.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <>
          {note && <p className={styles.list__note}>{note}</p>}
          <ul>
            {apps.map((app) => (
              <AppRow key={app.id} app={app} actions={<AppReviewActions app={app} />}>
                {app.description && <p>{app.description}</p>}
                {app.owner && <Profile creator={app.owner} variant="fullWithoutTime" fallback={profileFallbackFromRow(app.ownerRow)} />}
              </AppRow>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
