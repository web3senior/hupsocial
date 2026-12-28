'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { PaletteIcon, ProhibitIcon, SealCheckIcon } from '@phosphor-icons/react'
import { usePremium } from '@/hooks/usePremium'
import { getUserBadges } from '@/lib/api'
import { ACCENT_CHOICES, badgeKey } from '@/lib/profileForm'
import Part from './Part'
import styles from './LookFields.module.scss'

/**
 * How a profile looks to everyone: its accent colour, which comes with Premium, and the community tag
 * worn beside the name, for people who are in a community that has one.
 * @param {Object} props
 * @param {string} props.address
 * @param {string} props.accent '' for none.
 * @param {(accent: string) => void} props.onAccent
 * @param {object | null} props.badge
 * @param {(badge: object | null) => void} props.onBadge
 */
export default function LookFields({ address, accent, onAccent, badge, onBadge }) {
  const { isPremium, isLoading } = usePremium()
  const { data: badges = [] } = useSWR(['profile-editor-badges', address], () => getUserBadges(address), { revalidateOnFocus: false })

  return (
    <Part title="Look">
      <fieldset className={styles.look}>
        <legend className={styles.look__name}>Accent colour</legend>
        {isPremium ? (
          <AccentChoices accent={accent} onAccent={onAccent} />
        ) : (
          !isLoading && (
            <div className={styles.look__locked}>
              {/* In a tab of its own: leaving would throw away what was typed */}
              <Link href="/premium" target="_blank" className={styles.look__premium}>
                <SealCheckIcon size={16} weight="fill" aria-hidden="true" />
                Choose one with Premium
              </Link>
              {/* One from an earlier Premium stays until its owner wants it gone */}
              {accent && (
                <button type="button" className={styles.look__clear} onClick={() => onAccent('')}>
                  <span className={styles.look__spot} style={{ '--choice': accent }} aria-hidden="true" />
                  Remove yours
                </button>
              )}
            </div>
          )
        )}
      </fieldset>

      {badges.length > 0 && (
        <fieldset className={styles.look}>
          <legend className={styles.look__name}>Community tag</legend>
          <div className={styles.look__tags}>
            {[null, ...badges].map((one) => (
              <label key={badgeKey(one)} className={styles.look__tag} title={one ? `Member of ${one.communityName}` : undefined}>
                <input type="radio" name="community-tag" checked={badgeKey(badge) === badgeKey(one)} onChange={() => onBadge(one)} />
                {one?.logoUrl && <img src={one.logoUrl} alt="" width={16} height={16} />}
                {one ? one.tag : 'None'}
              </label>
            ))}
          </div>
          <p className={styles.look__note}>Shows next to your name for as long as you are in the community.</p>
        </fieldset>
      )}
    </Part>
  )
}

function AccentChoices({ accent, onAccent }) {
  const isOwn = accent !== '' && !ACCENT_CHOICES.some(({ value }) => value === accent)

  return (
    <>
      <div className={styles.look__colours}>
        <label className={styles.look__colour} title="None">
          <input type="radio" name="accent" aria-label="None" checked={accent === ''} onChange={() => onAccent('')} />
          <ProhibitIcon size={18} aria-hidden="true" />
        </label>
        {ACCENT_CHOICES.map(({ name, value }) => (
          <label key={value} className={styles.look__colour} style={{ '--choice': value }} title={name}>
            <input type="radio" name="accent" aria-label={name} checked={accent === value} onChange={() => onAccent(value)} />
          </label>
        ))}
        {/* The browser's own colour window, behind a spot that wears what was picked in it */}
        <label className={styles.look__colour} style={isOwn ? { '--choice': accent } : undefined} data-own={isOwn ? 'picked' : ''} title="Your own colour">
          <input type="color" aria-label="Your own colour" value={accent || ACCENT_CHOICES[4].value} onChange={(event) => onAccent(event.target.value)} />
          <PaletteIcon size={16} weight="fill" aria-hidden="true" />
        </label>
      </div>
      <p className={styles.look__note}>Colours your profile page, in place of the network’s colour.</p>
    </>
  )
}
