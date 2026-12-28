'use client'

import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { CameraIcon, CaretLeftIcon, CaretRightIcon, CheckIcon, NotePencilIcon, TextAlignLeftIcon, UserPlusIcon, XIcon } from '@phosphor-icons/react'
import NewPost from '@/components/NewPost'
import { useProfile } from '@/hooks/useProfile'
import useRailScroll from '@/hooks/useRailScroll'
import useStoredChoice from '@/hooks/useStoredChoice'
import { getPostCount } from '@/lib/api'
import { extractIPFSCid } from '@/lib/storageHelper'
import styles from './ProfileSetup.module.scss'

const FOLLOW_GOAL = 10
const VISIBILITY = ['open', 'closed']

// A profile without a picture is served the default one, so having any picture is not the answer
const hasOwnPicture = (profile) => Boolean(profile.profileImage) && extractIPFSCid(profile.profileImage) !== process.env.NEXT_PUBLIC_DEFAULT_PFP_CID

/**
 * "Finish your profile": the first things to do on a new account, as a row of cards. Only for the
 * owner. Gone once every step is done or the owner closes it, which is remembered per wallet.
 * @param {Object} props
 * @param {string} props.address The owner's EVM wallet.
 * @param {number} [props.followingCount] Undefined until it is known.
 * @param {(field: string) => void} props.onEditProfile Opens the profile editor at a field, '' for its beginning.
 * @param {() => void} props.onPosted Runs once a post written from here can be read.
 */
export default function ProfileSetup({ address, followingCount, onEditProfile, onPosted }) {
  const titleId = useId()
  const railRef = useRef(null)
  const [isComposing, setIsComposing] = useState(false)
  const [visibility, setVisibility] = useStoredChoice(`profile-setup:${address.toLowerCase()}`, VISIBILITY)
  const { profile } = useProfile(address)
  const isClosed = visibility === 'closed'
  const { data: postCount, mutate: setPostCount } = useSWR(isClosed ? null : ['profile-setup-posts', address.toLowerCase()], () => getPostCount(address, address, 'original'), {
    revalidateOnFocus: false,
  })

  // Nothing is drawn on a guess: a step shown as open and then ticked off reads as a glitch
  const isKnown = Boolean(profile) && !profile.unresolved && postCount !== undefined && followingCount !== undefined

  const steps = isKnown
    ? [
        {
          id: 'photo',
          icon: CameraIcon,
          title: 'Add a profile photo',
          text: 'Make it easier for people to recognize you.',
          action: 'Add',
          onClick: () => onEditProfile(''),
          isDone: hasOwnPicture(profile),
        },
        {
          id: 'bio',
          icon: TextAlignLeftIcon,
          title: 'Write a bio',
          text: 'Tell people who you are and what you’re into.',
          action: 'Write',
          onClick: () => onEditProfile('description'),
          isDone: Boolean(profile.description?.trim()),
        },
        {
          id: 'post',
          icon: NotePencilIcon,
          title: 'Create a post',
          text: 'Say what’s on your mind or share a recent highlight.',
          action: 'Create',
          onClick: () => setIsComposing(true),
          isDone: postCount > 0,
        },
        {
          id: 'follow',
          icon: UserPlusIcon,
          title: `Follow ${FOLLOW_GOAL} people`,
          text: followingCount > 0 ? `You follow ${followingCount} so far. Fill your feed with posts you like.` : 'Fill your feed with posts that interest you.',
          action: 'Find people',
          href: '/search',
          isDone: followingCount >= FOLLOW_GOAL,
        },
      ]
    : []

  const left = steps.filter((step) => !step.isDone).length
  const isShown = !isClosed && left > 0
  const { canScrollLeft, canScrollRight, scrollByPage } = useRailScroll(railRef, [isShown])

  // The composer outlives the row: closing it mid-write would lose what was typed
  return (
    <>
      {isShown && (
        <section className={styles.setup} aria-labelledby={titleId}>
          <header className={styles.setup__header}>
            <h2 id={titleId} className={styles.setup__title}>
              Finish your profile
            </h2>
            <span className={styles.setup__left}>{left} left</span>
            {(canScrollLeft || canScrollRight) && (
              <div className={styles.setup__arrows}>
                <button type="button" className={styles.setup__tool} aria-label="Previous steps" disabled={!canScrollLeft} onClick={() => scrollByPage(-1)}>
                  <CaretLeftIcon size={14} weight="bold" aria-hidden="true" />
                </button>
                <button type="button" className={styles.setup__tool} aria-label="More steps" disabled={!canScrollRight} onClick={() => scrollByPage(1)}>
                  <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
                </button>
              </div>
            )}
            <button type="button" className={styles.setup__tool} aria-label="Hide these steps" title="Hide" onClick={() => setVisibility('closed')}>
              <XIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          </header>

          <ul ref={railRef} className={styles.setup__rail}>
            {/* What is still to do comes first; the sort keeps the order within each half */}
            {steps
              .toSorted((a, b) => a.isDone - b.isDone)
              .map((step) => (
                <Step key={step.id} step={step} />
              ))}
          </ul>
        </section>
      )}

      {isComposing && (
        <NewPost
          onClose={() => setIsComposing(false)}
          onConfirmed={() => {
            setPostCount((count) => (count ?? 0) + 1, { revalidate: false })
            onPosted()
          }}
        />
      )}
    </>
  )
}

const Step = ({ step }) => {
  const Icon = step.isDone ? CheckIcon : step.icon

  return (
    <li className={styles.setup__card}>
      <span className={styles.setup__icon} aria-hidden="true">
        <Icon size={24} weight={step.isDone ? 'bold' : 'regular'} />
      </span>
      <h3 className={styles.setup__name}>{step.title}</h3>
      <p className={styles.setup__text}>{step.text}</p>
      {step.isDone ? (
        <span className={clsx(styles.setup__action, styles['setup__action--done'])}>Done</span>
      ) : step.href ? (
        <Link href={step.href} className={styles.setup__action}>
          {step.action}
        </Link>
      ) : (
        <button type="button" className={styles.setup__action} onClick={step.onClick}>
          {step.action}
        </button>
      )}
    </li>
  )
}
