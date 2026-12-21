'use client'

import { useState } from 'react'
import { CheckIcon, UserIcon } from '@phosphor-icons/react'
import Avatar from './Avatar'
import PremiumBadge from './PremiumBadge'
import styles from './PremiumPreview.module.scss'

const ACCENTS = [
  ['Blue', '#1972ed'],
  ['Violet', '#8054ea'],
  ['Pink', '#dc377d'],
  ['Orange', '#ee7624'],
  ['Teal', '#009b87'],
]

// A local preview only. The profile editor is the only place that saves an accent.
export default function PremiumPreview({ profile }) {
  const [accent, setAccent] = useState(ACCENTS[0][1])
  const name = profile?.fullName || profile?.name || (profile?.username && `@${profile.username}`) || 'Your name'

  return (
    <div className={styles.preview} style={{ '--preview-accent': accent }}>
      <div className={styles.preview__identity}>
        <span className={styles.preview__avatar}>
          {profile?.profileImage ? <Avatar src={profile.profileImage} size={40} alt="" /> : <UserIcon size={22} aria-hidden="true" />}
        </span>
        <div className={styles.preview__text}>
          <div className={styles.preview__name}>
            <strong>{name}</strong>
            <PremiumBadge premium={{ premium: true }} size="lg" />
          </div>
          <span>Profile preview</span>
        </div>
      </div>
      <div className={styles.preview__swatches} role="group" aria-label="Preview a profile colour">
        {ACCENTS.map(([label, colour]) => (
          <button
            key={colour}
            type="button"
            style={{ '--swatch': colour }}
            aria-label={label}
            aria-pressed={accent === colour}
            className={styles.preview__swatch}
            onClick={() => setAccent(colour)}
          >
            {accent === colour && <CheckIcon weight="bold" size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  )
}
