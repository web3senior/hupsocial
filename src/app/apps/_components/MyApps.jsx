'use client'

import { useRef } from 'react'
import { PlusIcon, WalletIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import { spotDay } from '@/hooks/useSpots'
import { reviewState } from '@/lib/apps'
import { openConnect } from '@/lib/connectDialog'
import AppButton from './AppButton'
import AppOwnerActions from './AppOwnerActions'
import AppRow from './AppRow'
import AppStatus from './AppStatus'
import FeatureAppDialog from './FeatureAppDialog'
import styles from './AppList.module.scss'

// What the badge beside the name means for the person who listed the app
const NOTES = {
  waiting: 'People can find it and open its site. It can run inside Hup once a reviewer has approved it.',
  link: 'A reviewer kept it as a link to its own site.',
  hidden: 'A reviewer took it out of Apps, so only you can see it here.',
}

/** What the connected wallet has listed, with the ways to change it. */
export default function MyApps({ wallet, apps, isLoading, openForm }) {
  const featureRef = useRef(null)

  if (!wallet) {
    return (
      <div className={styles.blank}>
        <strong>Connect your wallet</strong>
        <p>The apps you list belong to your wallet, so that is how you find them again.</p>
        <AppButton icon={WalletIcon} tone="primary" onClick={() => openConnect()}>
          Connect
        </AppButton>
      </div>
    )
  }

  if (isLoading) return <ContentSpinner />

  if (!apps.length) {
    return (
      <div className={styles.blank}>
        <strong>You haven’t listed an app yet</strong>
        <p>It’s free, and all you need is a link and a line about what it does.</p>
        <AppButton icon={PlusIcon} tone="primary" onClick={() => openForm()}>
          List your app
        </AppButton>
      </div>
    )
  }

  return (
    <section className={styles.list} aria-label="Your apps">
      <ul>
        {apps.map((app) => (
          <AppRow
            key={app.id}
            app={app}
            status={<AppStatus app={app} />}
            actions={<AppOwnerActions app={app} onFeature={(next) => featureRef.current?.open(next)} onEdit={openForm} />}
          >
            {NOTES[reviewState(app)] && <p>{NOTES[reviewState(app)]}</p>}
            {app.featuredUntil && <p>Featured until {spotDay(app.featuredUntil)}.</p>}
          </AppRow>
        ))}
      </ul>
      <FeatureAppDialog ref={featureRef} />
    </section>
  )
}
