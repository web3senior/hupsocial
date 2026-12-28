'use client'

import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { ChatCircleIcon, PaperPlaneTiltIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import Avatar from '@/components/ui/Avatar'
import { Identicon } from '@/components/ui/UniversalIdentity/Identicon'
import { DEFAULT_PFP, DEFAULT_USERNAME, useProfile } from '@/hooks/useProfile'
import { sameAddress, shortAddress } from '@/lib/address'
import styles from './NotificationToast.module.scss'

const AVATAR_SIZE = 36
const PROFILE_WAIT_MS = 2500

const countFormat = new Intl.NumberFormat('en')
const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })
const pluralRules = new Intl.PluralRules('en')

const hasPicture = (profile) => Boolean(profile?.profileImage) && profile.profileImage !== DEFAULT_PFP

// Only the sender goes into the notification stack. Private text stays in the conversation.
export function showMessageToast({ address, others = 0, room = false, onAction }) {
  if (document.visibilityState !== 'visible' || document.querySelector('dialog[open]')) return
  const verb = room ? 'posted in Chat' : others ? 'sent you messages' : 'sent you a message'
  return toast(notificationText(address, others, verb), 'notification', {
    icon: <NotificationToastAvatar address={address} icon={room ? ChatCircleIcon : PaperPlaneTiltIcon} />,
    tone: 'message',
    onAction,
  })
}

/**
 * The live toast's icon slot: the actor's profile picture, their blockie when they never set
 * one, and the action's glyph pinned to the corner in its tone (heart for a like, arrows for a
 * repost). Rendered into the toast through its own React root, so it reads the same global SWR
 * cache the feed does and fills in when the profile lands rather than holding the toast back.
 */
export function NotificationToastAvatar({ address, icon: Icon, weight }) {
  const { profile, isLoading } = useProfile(address)

  return (
    <span className={styles['notification-toast__avatar']} data-toast-picture="">
      {isLoading && !profile ? (
        <span className={clsx(styles['notification-toast__picture'], styles['notification-toast__picture--pending'])} />
      ) : hasPicture(profile) ? (
        <Avatar src={profile.profileImage} size={AVATAR_SIZE} className={styles['notification-toast__picture']} loading="eager" />
      ) : (
        <Identicon address={address} size={AVATAR_SIZE} className={styles['notification-toast__picture']} />
      )}
      {Icon && (
        <span className={styles['notification-toast__badge']} aria-hidden="true">
          <Icon weight={weight ?? 'fill'} />
        </span>
      )}
    </span>
  )
}

export function notificationText(address, others, verb) {
  return function renderNotification(show) {
    return <NotificationToastText address={address} others={others} verb={verb} show={show} />
  }
}

function NotificationToastText({ address, others, verb, show }) {
  const { profile, isLoading } = useProfile(address)
  const [expired, setExpired] = useState(false)
  const pending = !profile && isLoading
  useEffect(() => {
    if (!pending) return undefined
    const timer = setTimeout(() => setExpired(true), PROFILE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [pending])
  if (pending && !expired) return null

  const name = [profile?.fullName, profile?.name, profile?.username]
    .map((value) => typeof value === 'string' ? value.trim() : '')
    .find((value) => value && value !== DEFAULT_USERNAME && !sameAddress(value, address) && value.replace('...', '…') !== shortAddress(address))
  return <NotificationSentence name={name || 'Someone'} others={others} verb={verb} show={show} />
}

function NotificationSentence({ name: initialName, others, verb, show }) {
  // Keep the first visible name stable even if a slow profile arrives after the timeout.
  const [name] = useState(initialName)
  const who = others > 0 ? [name, `${countFormat.format(others)} ${pluralRules.select(others) === 'one' ? 'other' : 'others'}`] : [name]

  // ListFormat supplies the joining "and"; formatToParts keeps the name its own part so it alone is bold
  return (
    <span ref={show} className={styles['notification-toast__text']}>
      {listFormat.formatToParts(who).map((part, index) =>
        index === 0 ? <strong key={index} className={styles['notification-toast__name']}>{part.value}</strong> : part.value,
      )}
      {` ${verb}`}
    </span>
  )
}
