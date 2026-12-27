'use client'

/**
 * What there is to know about somebody besides what they post: achievements, a year of onchain
 * activity, interests and tags. In a wide window it stands beside the posts, as cards; in a narrow one
 * it is a tab (UserProfile decides which, and never shows both).
 */

import clsx from 'clsx'
import AchievementsRow from '@/components/achievements/AchievementsRow'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfile } from '@/hooks/useProfile'
import { sameAddress } from '@/lib/address'
import ActivityHeatmap from './ActivityHeatmap'
import ProfileInterests from './ProfileInterests'
import styles from './ProfileAbout.module.scss'

/** Tags are stored as JSON by some reads and as a list by others. */
const readTags = (raw) => {
  let tags = raw
  if (typeof raw === 'string') {
    try {
      tags = JSON.parse(raw)
    } catch (error) {
      console.error('Failed parsing profile tags:', error)
    }
  }
  return Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string' && tag.trim() !== '') : []
}

/**
 * @param {Object} props
 * @param {string} props.address The profile's wallet.
 * @param {boolean} [props.cards] Each part on a card of its own, for beside the posts.
 */
export default function ProfileAbout({ address, cards = false }) {
  const { profile, isLoading, mutate } = useProfile(address)
  const viewer = useActiveWallet()
  const isOwn = Boolean(viewer.isConnected && viewer.address && sameAddress(viewer.address, address))
  if (isLoading || !profile) return null

  const tags = readTags(profile.tags)

  return (
    <div className={clsx(styles.about, cards && styles['about--cards'])}>
      {/* A part with nothing in it leaves its box empty, and an empty box is not shown */}
      <div className={styles.about__part}>
        <AchievementsRow
          achievements={profile.achievements}
          address={address}
          owner={isOwn}
          onSaved={(achievements) => mutate({ ...profile, achievements }, { revalidate: false })}
        />
      </div>
      {/* On every profile: at a glance, whether an account is real and active */}
      <div className={styles.about__part}>
        <ActivityHeatmap address={address} />
      </div>
      <div className={styles.about__part}>
        <ProfileInterests interests={profile.interests} />
      </div>
      <div className={styles.about__part}>
        {tags.length > 0 && (
          <section aria-label="Tags">
            <h3 className={styles.about__title}>Tags</h3>
            <ul className={styles.about__tags}>
              {tags.map((tag, index) => (
                <li key={index} className={styles.about__tag}>
                  {tag}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
