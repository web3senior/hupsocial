'use client'

/**
 * What a profile is into, as a row of pills under the bio.
 *
 * The free-form `tags` beside it stay what they are — a hashtag line anyone can write anything
 * into. These are picked from config/interestOptions.js instead, because a pill is drawn from an
 * icon and a pair of colours and neither can be invented from an arbitrary string.
 *
 * Compact on purpose: the colour lives in the icon's bubble, not across a whole tile, so the set
 * sits at the same weight as the achievement marks beside it instead of outshouting the header.
 * The pills wrap, so every interest is visible without a sideways rail.
 *
 * Each pill is a search: an interest nobody can act on is decoration, and the one thing a visitor
 * wants after reading "Photography" on a profile is more of it.
 */

import Link from 'next/link'
import { useMemo } from 'react'
import clsx from 'clsx'
import { resolveInterests } from '@/config/interestOptions'
import InterestIcon from '@/components/ui/InterestIcon'
import styles from './ProfileInterests.module.scss'

export default function ProfileInterests({ interests: raw, className }) {
  // Serves slugs, not resolved entries, so the list has to be turned back into pills here — and
  // an unknown slug is dropped by the resolver rather than rendered as a blank one.
  const interests = useMemo(() => resolveInterests(raw), [raw])

  if (interests.length === 0) return null

  return (
    <section className={clsx(styles.interests, className)} aria-label="Interests">
      <h3 className={styles.interests__title}>Interests</h3>

      <ul className={styles.interests__list}>
        {interests.map((interest) => (
          <li key={interest.slug}>
            {/* The gradient rides on custom properties rather than a class per interest —
                thirty catalogue entries would otherwise be thirty near-identical rules. */}
            <Link
              className={styles.interests__pill}
              href={`/search?q=${encodeURIComponent(interest.label)}`}
              style={{ '--interest-from': interest.gradient[0], '--interest-to': interest.gradient[1] }}
              title={`Search ${interest.label}`}
            >
              <span className={styles.interests__bubble} aria-hidden="true">
                <InterestIcon slug={interest.slug} size={14} className={styles.interests__icon} />
              </span>
              <span className={styles.interests__label}>{interest.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
