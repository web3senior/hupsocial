'use client'

import { useId, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import useSWR from 'swr'
import { useChainId, useSignMessage } from 'wagmi'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { ArrowBendUpLeftIcon, ChatCircleDotsIcon, TrashIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import Identity, { Face } from '@/components/launchpad/CoinProfile'
import { sameAddress } from '@/lib/address'
import { clearChatToken, ensureChatSession, readChatToken, subscribeChatToken } from '@/lib/chatApi'
import { chatParagraphs } from '@/lib/chatText'
import { openConnect } from '@/lib/connectDialog'
import { formatCount, timeAgo } from '@/lib/launchpad/format'
import styles from './CoinComments.module.scss'

const MAX_CHARS = 1000

const read = async (url) => {
  const response = await fetch(url)
  const body = await response.json().catch(() => null)
  if (!body?.success) throw new Error(body?.error || 'Could not load the comments')
  return body.data
}

const write = async (url, token, init) => {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } })
  const body = await response.json().catch(() => null)
  if (!body?.success) {
    const error = new Error(body?.error || 'That did not go through')
    error.status = response.status
    throw error
  }
  return body.data
}

/** A comment's text, links made clickable, the way the chat shows them. */
function Body({ text }) {
  return (
    <p className={styles.comment__body}>
      {chatParagraphs(text).map((parts, row) => (
        <span key={row} className={styles.comment__paragraph}>
          {parts.map((part, index) =>
            part.type === 'link' ? (
              <a key={index} href={part.value} target="_blank" rel="nofollow noopener noreferrer">
                {part.value}
              </a>
            ) : (
              <span key={index}>{part.value}</span>
            ),
          )}
        </span>
      ))}
    </p>
  )
}

/**
 * Coin Comments
 * The talk under a coin's page, kept in Hup's coin tables. Reading is open; writing takes the
 * same one-time wallet sign-in as the chat, so a reader signed in there can comment at once.
 * @param {Object} props
 * @param {string} [props.token] The coin, for its launchpad thread.
 * @param {string} [props.url] Any other thread with the same API shape (Up or Down markets use
 *   /api/v1/updown/<marketId>/comments); wins over `token`.
 */
export default function CoinComments({ token, url: threadUrl, variant }) {
  const { address, isConnected } = useEvmWallet()
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()
  const me = isConnected && address ? address.toLowerCase() : null
  const session = useSyncExternalStore(
    subscribeChatToken,
    () => readChatToken(me),
    () => null,
  )
  const url = threadUrl || `/api/v1/launchpad/${token}/comments`
  const { data, mutate, isLoading, error } = useSWR(url, read, { refreshInterval: 30_000 })
  // Older pages, appended under the first as the reader asks for them
  const [older, setOlder] = useState({ comments: [], hasMore: null })
  const [loadingMore, setLoadingMore] = useState(false)
  const [signingIn, setSigningIn] = useState(false)

  const comments = [...(data?.comments ?? []), ...older.comments.filter((comment) => !data?.comments?.some((item) => item.id === comment.id))]
  const hasMore = older.hasMore ?? data?.hasMore

  const signIn = async () => {
    if (!me) return openConnect() || toast('Connect a wallet first', 'error')
    setSigningIn(true)
    try {
      await ensureChatSession(me, signMessageAsync, chainId)
    } catch (signError) {
      if (signError?.name !== 'UserRejectedRequestError') toast(signError?.message || 'Could not sign in', 'error')
    } finally {
      setSigningIn(false)
    }
  }

  // A session the server no longer honours is dropped, and the sign-in button comes back
  const guard = (failure) => {
    if (failure.status === 401) clearChatToken(me)
    toast(failure.message, 'error')
  }

  const post = async (body, parentId = null) => {
    try {
      await write(url, session, { method: 'POST', body: JSON.stringify({ body, parentId }) })
      await mutate()
      return true
    } catch (failure) {
      guard(failure)
      return false
    }
  }

  const remove = async (id) => {
    try {
      await write(url, session, { method: 'DELETE', body: JSON.stringify({ id }) })
      setOlder((current) => ({ ...current, comments: current.comments.filter((comment) => comment.id !== id) }))
      await mutate()
    } catch (failure) {
      guard(failure)
    }
  }

  const loadMore = async () => {
    const last = comments[comments.length - 1]
    if (!last) return
    setLoadingMore(true)
    try {
      const page = await read(`${url}?before=${last.id}`)
      setOlder((current) => ({ comments: [...current.comments, ...page.comments], hasMore: page.hasMore }))
    } catch (failure) {
      toast(failure.message, 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <section className={clsx(styles.comments, variant === 'market' && styles['comments--market'])} aria-labelledby="comments-title">
      <h2 id="comments-title" className={styles.comments__title}>
        Comments
        {data?.total > 0 && <span className={styles.comments__count}>{formatCount(data.total)}</span>}
      </h2>

      {!me ? (
        <div className={styles.gate}>
          <span>Connect a wallet to join the discussion.</span>
          <button type="button" className={styles.gate__button} onClick={() => openConnect()}>
            Connect
          </button>
        </div>
      ) : !session ? (
        <div className={styles.gate}>
          <span>One signature signs you in for the chat and comments, for a week.</span>
          <button type="button" className={styles.gate__button} onClick={signIn} disabled={signingIn}>
            {signingIn ? 'Waiting for your wallet…' : 'Sign in to comment'}
          </button>
        </div>
      ) : (
        <Composer me={me} onPost={(body) => post(body)} placeholder={variant === 'market' ? 'Share your take on this market…' : 'Say something about this coin…'} />
      )}

      {isLoading ? (
        <div className={`${styles.comments__loading} shimmer`} />
      ) : error ? (
        <EmptyState size="sm">The comments could not be loaded.</EmptyState>
      ) : comments.length === 0 ? (
        <EmptyState icon={ChatCircleDotsIcon} size="sm">
          No comments yet. Start the discussion.
        </EmptyState>
      ) : (
        <ol className={styles.list}>
          {comments.map((comment) => (
            <Comment key={comment.id} comment={comment} me={me} canWrite={Boolean(session)} onReply={(body) => post(body, comment.id)} onDelete={remove} />
          ))}
        </ol>
      )}

      {hasMore && (
        <button type="button" className={styles.more} onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? <Spinner size={14} color="currentColor" label="Loading" /> : 'Show older comments'}
        </button>
      )}
    </section>
  )
}

function Comment({ comment, me, canWrite, onReply, onDelete }) {
  const [replying, setReplying] = useState(false)
  return (
    <li className={styles.comment}>
      <Face wallet={comment.author} size={32} />
      <div className={styles.comment__main}>
        <Line comment={comment} me={me} onDelete={onDelete}>
          {canWrite && (
            <button type="button" className={styles.action} onClick={() => setReplying((on) => !on)}>
              <ArrowBendUpLeftIcon size={14} aria-hidden="true" /> Reply
            </button>
          )}
        </Line>

        {comment.replies?.length > 0 && (
          <ol className={styles.replies}>
            {comment.replies.map((reply) => (
              <li key={reply.id} className={styles.reply}>
                <Face wallet={reply.author} size={24} />
                <div className={styles.comment__main}>
                  <Line comment={reply} me={me} onDelete={onDelete} />
                </div>
              </li>
            ))}
          </ol>
        )}

        {replying && (
          <Composer
            me={me}
            compact
            autoFocus
            placeholder="Write a reply…"
            onPost={async (body) => {
              const sent = await onReply(body)
              if (sent) setReplying(false)
              return sent
            }}
            onCancel={() => setReplying(false)}
          />
        )}
      </div>
    </li>
  )
}

/** The author, when, the text, and the actions under it. */
function Line({ comment, me, onDelete, children }) {
  const mine = sameAddress(comment.author, me)
  return (
    <>
      <div className={styles.comment__meta}>
        <Identity address={comment.author} size={0} className={styles.comment__author} />
        {mine && <em className={styles.comment__you}>You</em>}
        <time dateTime={new Date(comment.createdAt).toISOString()}>{timeAgo(comment.createdAt, { narrow: true })}</time>
      </div>
      <Body text={comment.body} />
      <div className={styles.comment__actions}>
        {children}
        {mine && (
          <button
            type="button"
            className={clsx(styles.action, styles['action--danger'])}
            onClick={() => {
              if (window.confirm('Delete this comment?')) onDelete(comment.id)
            }}
          >
            <TrashIcon size={14} aria-hidden="true" /> Delete
          </button>
        )}
      </div>
    </>
  )
}

function Composer({ me, onPost, onCancel, placeholder, compact = false, autoFocus = false }) {
  const inputId = useId()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    const sent = await onPost(body)
    if (sent) setText('')
    setSending(false)
  }
  return (
    <form className={clsx(styles.composer, compact && styles['composer--compact'])} onSubmit={submit} aria-label={compact ? 'Write a reply' : 'Add a comment'}>
      {!compact && <Face wallet={me} size={32} />}
      <div className={styles.composer__box}>
        <label className={styles.composer__label} htmlFor={inputId}>{compact ? 'Your reply' : 'Your comment'}</label>
        <textarea
          id={inputId}
          name="comment"
          value={text}
          rows={2}
          maxLength={MAX_CHARS}
          placeholder={placeholder}
          autoFocus={autoFocus}
          aria-describedby={`${inputId}-count`}
          readOnly={sending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
          }}
        />
        <div className={styles.composer__bar}>
          <span id={`${inputId}-count`} className={styles.composer__count}>
            {text.length}/{MAX_CHARS}
          </span>
          {onCancel && (
            <button type="button" className={styles.action} onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="submit" className={styles.composer__send} disabled={!text.trim() || sending}>
            {sending ? <Spinner size={14} color="currentColor" label="Posting" /> : compact ? 'Reply' : 'Post'}
          </button>
        </div>
      </div>
    </form>
  )
}

