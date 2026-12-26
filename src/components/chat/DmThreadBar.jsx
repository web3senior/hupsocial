'use client'

/**
 * @file components/chat/DmThreadBar.jsx
 * @description The dock's bar while a private conversation is open: who it is with and the way back
 * to the list, the conversation's own menu, and the lock that closes messages on this browser.
 */

import clsx from 'clsx'
import { ArrowLeftIcon, KeyIcon, LockKeyIcon, LockKeyOpenIcon, PushPinIcon, PushPinSlashIcon, UserIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import NativePopover from '@/components/ui/NativePopover'
import { useProfile } from '@/hooks/useProfile'
import { sameAddress } from '@/lib/address'
import { isDmKeyRemembered } from '@/lib/dm/dmKeyStore'
import ChatMenu, { MenuItem, MenuList } from './ChatMenu'
import { SavedFace } from './DmList'
import dock from './ChatDock.module.scss'
import styles from './DmThreadBar.module.scss'

/**
 * @param {object} props
 * @param {string} props.me
 * @param {string} props.peer
 * @param {number} props.unread What waits in the other conversations.
 * @param {Function|null} props.onBack Null while the list stands beside the conversation.
 */
export function DmThreadTitle({ me, peer, unread, onBack }) {
  return (
    <div className={clsx(styles.title, !onBack && styles['title--beside'])}>
      {onBack && (
        <button
          type="button"
          className={clsx(dock.dock__iconButton, styles.title__back)}
          onClick={onBack}
          aria-label={unread > 0 ? `Back to messages, ${unread} unread` : 'Back to messages'}
          title="Back to messages"
        >
          <ArrowLeftIcon size={18} weight="bold" aria-hidden="true" />
          {unread > 0 && (
            <span className={dock.badge} aria-hidden="true">
              {unread > 98 ? '99+' : unread}
            </span>
          )}
        </button>
      )}
      {sameAddress(peer, me) ? (
        <span className={styles.title__saved}>
          <SavedFace />
          <span className={styles.title__words}>
            <span className={styles.title__name}>Saved Messages</span>
            <span className={styles.title__line}>Only you can read these</span>
          </span>
        </span>
      ) : (
        <Profile creator={peer} variant="fullWithoutTime" hoverCard={false} className={styles.title__who} />
      )}
    </div>
  )
}

/**
 * @param {object} props
 * @param {string} props.me
 * @param {string} props.peer
 * @param {{isPinned: boolean, onTogglePin: Function|null}|null} props.pin Null until the conversation has said.
 * @param {Function} props.onLock
 */
export function DmThreadMenu({ me, peer, pin, onLock }) {
  const isSelf = sameAddress(peer, me)
  const { profile } = useProfile(isSelf ? null : peer)
  return (
    <ChatMenu label="Conversation options" title="More" className={dock.dock__iconButton}>
      {({ close }) => {
        const then = (run) => () => {
          close()
          run?.()
        }
        return (
          <MenuList label="Conversation options" onClose={close}>
            {!isSelf && (
              <MenuItem icon={UserIcon} label="View profile" href={profile?.username ? `/@${profile.username}` : `/${peer}`} onClick={then()} />
            )}
            {pin?.onTogglePin && (
              <MenuItem
                icon={pin.isPinned ? PushPinSlashIcon : PushPinIcon}
                label={pin.isPinned ? 'Unpin conversation' : 'Pin to the top'}
                onClick={then(pin.onTogglePin)}
              />
            )}
            <MenuItem icon={LockKeyIcon} label="Lock messages" onClick={then(onLock)} />
          </MenuList>
        )
      }}
    </ChatMenu>
  )
}

/**
 * The open padlock over the list: messages are open on this browser, and here are the two things to
 * do about that.
 * @param {object} props
 * @param {string} props.me
 * @param {Function} props.onLock
 * @param {Function|undefined} props.onShowRecovery
 */
export function DmLockButton({ me, onLock, onShowRecovery }) {
  return (
    <NativePopover
      placement="bottom-end"
      className={styles.lock}
      trigger={
        <button type="button" className={dock.dock__iconButton} aria-label="Lock messages, or see your recovery code" title="Lock and recovery">
          <LockKeyOpenIcon size={18} weight="bold" aria-hidden="true" />
        </button>
      }
    >
      {({ close }) => (
        <>
          <p className={styles.lock__text}>
            <strong className={styles.lock__title}>Messages are open here</strong>
            {isDmKeyRemembered(me) ? 'This browser won’t ask for your password again.' : 'This browser can’t remember them, so they close with this tab.'}
          </p>
          <LockChoice icon={KeyIcon} name="Recovery code" hint="Opens them if you forget your password" onClick={onShowRecovery} onDone={close} />
          <LockChoice icon={LockKeyIcon} name="Lock messages" hint="When others use this browser too" onClick={onLock} onDone={close} />
        </>
      )}
    </NativePopover>
  )
}

function LockChoice({ icon: Icon, name, hint, onClick, onDone }) {
  return (
    <button
      type="button"
      className={styles.lock__choice}
      disabled={!onClick}
      onClick={() => {
        onDone()
        onClick()
      }}
    >
      <Icon size={20} aria-hidden="true" />
      <span className={styles.lock__words}>
        <span className={styles.lock__name}>{name}</span>
        <span className={styles.lock__hint}>{hint}</span>
      </span>
    </button>
  )
}
