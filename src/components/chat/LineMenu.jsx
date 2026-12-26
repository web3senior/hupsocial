'use client'

/**
 * @file components/chat/LineMenu.jsx
 * @description What can be done with one message: react to it, answer it, copy it, change or take
 * back one's own and, for a moderator, remove it or ban whoever wrote it. Anything that cannot be
 * undone asks first, in the same panel.
 */

import { useId, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  ArrowBendUpLeftIcon,
  CopyIcon,
  EraserIcon,
  LockKeyOpenIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  ShieldCheckIcon,
  ShieldSlashIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { profileDisplayName, useProfile } from '@/hooks/useProfile'
import { REACTIONS } from '@/lib/chatRows'
import ChatMenu, { MenuItem, MenuList } from './ChatMenu'
import styles from './LineMenu.module.scss'

const BAN_CHOICES = [1, 3, 7, 30]
const inDays = (count) => `${count} ${count === 1 ? 'day' : 'days'}`

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text)
    toast('Copied', 'success')
  } catch {
    // Refused in some frames and without a secure page
    toast('Could not copy the message', 'error')
  }
}

/**
 * The button beside a line and its menu.
 *
 * @param {object} props
 * @param {string} props.className The button's class.
 * @param {object} props.message A line the server has: one still sending has no menu.
 * @param {string} props.text What Copy takes, empty when there are no words in it.
 * @param {boolean} props.mine
 * @param {boolean} props.isModerator Whether whoever wrote it moderates the room.
 * @param {object|null} props.chatMe What the reader may do in the room, null in a private conversation.
 * @param {Function|null} props.onReply
 * @param {Function|null} props.onReact
 * @param {Function|null} props.onEdit
 * @param {Function|null} props.onDelete
 * @param {Function|null} props.onModerate
 * @param {Function|null} props.onRemoved
 */
export default function LineMenu({ className, ...actions }) {
  return (
    <ChatMenu label="Message options" title="More" className={className}>
      {({ close, reposition }) => <LineActions {...actions} onClose={close} onResize={reposition} />}
    </ChatMenu>
  )
}

function LineActions({ onClose, onResize, ...actions }) {
  const textId = useId()
  const listRef = useRef(null)
  const cancelRef = useRef(null)
  // Stands in for the list before something that cannot be undone: {key, title, text, confirm, run}
  const [question, setQuestion] = useState(null)
  const askedRef = useRef(null)

  // The focus goes to the harmless answer, and back to the item that asked when it is taken
  useLayoutEffect(() => {
    if (!question && !askedRef.current) return
    onResize()
    if (question) {
      askedRef.current = question.key
      cancelRef.current?.focus({ preventScroll: true })
      return
    }
    listRef.current?.querySelector(`[data-item="${askedRef.current}"]`)?.focus({ preventScroll: true })
    askedRef.current = null
  }, [question, onResize])

  if (question) {
    return (
      <div className={styles.question} role="group" aria-label={question.title} aria-describedby={textId}>
        <strong className={styles.question__title}>{question.title}</strong>
        <p className={styles.question__text} id={textId}>
          {question.text}
        </p>
        <div className={styles.question__answers}>
          <button ref={cancelRef} type="button" className={styles.question__answer} onClick={() => setQuestion(null)}>
            Cancel
          </button>
          <button
            type="button"
            className={clsx(styles.question__answer, styles['question__answer--danger'])}
            onClick={() => {
              onClose()
              question.run()
            }}
          >
            {question.confirm}
          </button>
        </div>
      </div>
    )
  }

  return (
    <MenuList ref={listRef} label="Message options" onClose={onClose}>
      <LineItems {...actions} onAsk={setQuestion} onDone={onClose} />
    </MenuList>
  )
}

function LineItems({ message, text, mine, isModerator, chatMe, onReply, onReact, onEdit, onDelete, onModerate, onRemoved, onAsk, onDone }) {
  const canModerate = Boolean(chatMe?.canModerate) && !mine
  // Only a moderator's question names the sender, and their byline has already read the profile
  const { profile } = useProfile(canModerate ? message.sender : null)
  const name = profileDisplayName(profile, message.sender)
  const then = (run) => () => {
    onDone()
    run()
  }

  return (
    <>
      {onReact && (
        <div className={styles.emojis} role="group" aria-label="React" data-menu-row="">
          {REACTIONS.map((emoji) => {
            const isMine = Boolean(message.reactions?.some((reaction) => reaction.emoji === emoji && reaction.mine))
            return (
              <button
                key={emoji}
                type="button"
                role="menuitemcheckbox"
                aria-checked={isMine}
                tabIndex={-1}
                className={clsx(styles.emojis__emoji, isMine && styles['emojis__emoji--mine'])}
                onClick={then(() => onReact(message.id, emoji))}
                aria-label={`React with ${emoji}`}
              >
                {emoji}
              </button>
            )
          })}
        </div>
      )}
      {onReply && <MenuItem data-item="reply" icon={ArrowBendUpLeftIcon} label="Reply" onClick={then(() => onReply(message))} />}
      {text && <MenuItem data-item="copy" icon={CopyIcon} label="Copy text" onClick={then(() => copyText(text))} />}
      {onEdit && <MenuItem data-item="edit" icon={PencilSimpleIcon} label="Edit" onClick={then(() => onEdit(message.id))} />}
      {onDelete && (
        <MenuItem
          data-item="delete"
          icon={TrashIcon}
          label="Delete"
          danger
          onClick={() =>
            onAsk({
              key: 'delete',
              title: 'Delete this message?',
              text: 'It goes for everyone, and it can’t be brought back.',
              confirm: 'Delete',
              run: () => onDelete(message.id),
            })
          }
        />
      )}
      {canModerate && (
        <div className={styles.moderation} role="group" aria-label="Moderation">
          <MenuItem
            data-item="remove"
            icon={EraserIcon}
            label="Remove message"
            danger
            onClick={() =>
              onAsk({
                key: 'remove',
                title: 'Remove this message?',
                text: 'It disappears for everyone, and it can’t be brought back.',
                confirm: 'Remove',
                run: () => onModerate({ action: 'delete', messageId: message.id }, () => onRemoved(message.id)),
              })
            }
          />
          <div className={styles.moderation__bans} role="group" aria-label={`Ban ${name}`} data-menu-row="">
            <ProhibitIcon size={18} aria-hidden="true" />
            <span className={styles.moderation__label}>Ban</span>
            {BAN_CHOICES.map((count) => (
              <button
                key={count}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-item={`ban-${count}`}
                className={styles.moderation__chip}
                aria-label={`Ban for ${inDays(count)}`}
                title={`Ban for ${inDays(count)}`}
                onClick={() =>
                  onAsk({
                    key: `ban-${count}`,
                    title: `Ban ${name} for ${inDays(count)}?`,
                    text: 'They can still read the chat, but not write in it.',
                    confirm: 'Ban',
                    run: () => onModerate({ action: 'ban', wallet: message.sender, days: count }, () => toast(`Banned for ${inDays(count)}`)),
                  })
                }
              >
                {count}d
              </button>
            ))}
          </div>
          <MenuItem
            data-item="unban"
            icon={LockKeyOpenIcon}
            label="Lift ban"
            onClick={then(() => onModerate({ action: 'unban', wallet: message.sender }, () => toast('Ban lifted')))}
          />
          {chatMe?.isAdmin && (
            <MenuItem
              data-item="role"
              icon={isModerator ? ShieldSlashIcon : ShieldCheckIcon}
              label={isModerator ? 'Remove moderator' : 'Make moderator'}
              onClick={then(() =>
                onModerate({ action: isModerator ? 'demote' : 'promote', wallet: message.sender }, () =>
                  toast(isModerator ? 'Moderator role removed' : 'Made a moderator')
                )
              )}
            />
          )}
        </div>
      )}
    </>
  )
}
