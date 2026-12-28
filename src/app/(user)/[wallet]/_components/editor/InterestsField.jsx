'use client'

import { useId, useState } from 'react'
import clsx from 'clsx'
import InterestIcon from '@/components/ui/InterestIcon'
import { INTEREST_OPTIONS, MAX_INTERESTS, resolveInterests } from '@/config/interestOptions'
import Part from './Part'
import styles from './InterestsField.module.scss'

const colours = ({ gradient }) => ({ '--interest-from': gradient[0], '--interest-to': gradient[1] })

/**
 * What somebody is into, picked from a fixed list. Only what is picked shows until they ask for the
 * list: all thirty of them are most of a phone's screen.
 * @param {Object} props
 * @param {string[]} props.picked Slugs from config/interestOptions.js.
 * @param {(slugs: string[]) => void} props.onChange
 */
export default function InterestsField({ picked, onChange }) {
  const listId = useId()
  const [isChoosing, setIsChoosing] = useState(false)
  const isFull = picked.length >= MAX_INTERESTS
  const chosen = resolveInterests(picked)

  const toggle = (slug) => onChange(picked.includes(slug) ? picked.filter((one) => one !== slug) : [...picked, slug])

  return (
    <Part
      title="Interests"
      note={`${picked.length} of ${MAX_INTERESTS}`}
      action={
        <button type="button" className={styles.interests__open} aria-expanded={isChoosing} aria-controls={listId} onClick={() => setIsChoosing(!isChoosing)}>
          {isChoosing ? 'Done' : 'Choose'}
        </button>
      }
    >
      <div id={listId}>
        {isChoosing ? (
          <ul className={styles.interests}>
            {INTEREST_OPTIONS.map((option) => {
              const isPicked = picked.includes(option.slug)

              return (
                <li key={option.slug}>
                  <button
                    type="button"
                    className={clsx(styles.interests__one, styles['interests__one--choice'], isPicked && styles['interests__one--picked'])}
                    style={colours(option)}
                    aria-pressed={isPicked}
                    disabled={!isPicked && isFull}
                    onClick={() => toggle(option.slug)}
                  >
                    <Pill option={option} />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : chosen.length > 0 ? (
          <ul className={styles.interests}>
            {chosen.map((option) => (
              <li key={option.slug} className={clsx(styles.interests__one, styles['interests__one--picked'])} style={colours(option)}>
                <Pill option={option} />
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.interests__none}>None yet. They show in About on your profile.</p>
        )}
      </div>
    </Part>
  )
}

const Pill = ({ option }) => (
  <>
    <span className={styles.interests__bubble} aria-hidden="true">
      <InterestIcon slug={option.slug} size={14} />
    </span>
    {option.label}
  </>
)
