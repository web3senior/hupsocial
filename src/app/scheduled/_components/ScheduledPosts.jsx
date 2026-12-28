'use client'

import { ContentSpinner, Spinner, PageLoader } from '@/components/Loading'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { useConnection, useSignMessage, useSignTypedData, useSwitchChain } from 'wagmi'
import { getPublicClient } from 'wagmi/actions'
import {
  ArrowSquareOutIcon,
  CalendarDotsIcon,
  CheckCircleIcon,
  PaperPlaneTiltIcon,
  WarningCircleIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { useClientMounted } from '@/hooks/useClientMount'
import { useActiveChain } from '@/hooks/useActiveChain'
import { appChains } from '@/config/contracts'
import { config } from '@/config/wagmi'
import EmptyState from '@/components/ui/EmptyState'
import SchedulePostDialog from '@/components/SchedulePostDialog'
import MediaGallery from '@/components/Gallery'
import { toast } from '@/components/NextToast'
import { renderMarkdown } from '@/lib/markdown'
import { trackPostPublication } from '@/lib/postPublication'
import {
  cancelScheduledPost,
  clearScheduleToken,
  deliverDueScheduledPosts,
  ensureScheduleSession,
  formatFromNow,
  formatWillSend,
  listScheduledPosts,
  localTimeZone,
  readScheduleToken,
  rescheduleScheduledPost,
  signScheduledPost,
  subscribeScheduleToken,
} from '@/lib/scheduledPosts'
import { useSidebarStore } from '@/stores/useSidebarStore'
import styles from './ScheduledPosts.module.scss'

const TABS = [
  { key: 'pending', label: 'Upcoming' },
  { key: 'history', label: 'Sent' },
]

// While a post is mid-publish the row flips on its own; poll it rather than make the author reload
const SENDING_POLL_MS = 5000
// "Post now" is signed a little in the past, so a wallet clock running ahead of the chain is not "too early"
const POST_NOW_BACKDATE_S = 30

const stateOf = (row) => {
  if (row.status === 'sending') return { key: 'sending', label: 'Publishing…', Icon: Spinner }
  if (row.status === 'sent') return { key: 'sent', label: 'Sent', Icon: CheckCircleIcon }
  if (row.status === 'failed') return { key: 'failed', label: row.lastError ? `Failed: ${row.lastError}` : 'Failed', Icon: WarningCircleIcon }
  if (row.status === 'cancelled') return { key: 'cancelled', label: 'Cancelled', Icon: XCircleIcon }
  if (row.attempts > 0 && row.lastError) return { key: 'retrying', label: `Retrying: ${row.lastError}`, Icon: WarningCircleIcon }
  return { key: 'queued', label: 'Goes onchain at this time, even while you are offline', Icon: PaperPlaneTiltIcon }
}

const textOf = (row) => row?.content?.elements?.[0]?.data?.text ?? ''
const mediaOf = (row) => row?.content?.elements?.[1]?.data?.items ?? []
const isDeclined = (error) => /rejected|denied|cancel/i.test(error?.shortMessage || error?.message || '') || error?.code === 4001

export default function ScheduledPosts() {
  const { address, isConnected, chain: walletChain } = useConnection()
  const { chainId } = useActiveChain()
  const { signMessageAsync } = useSignMessage()
  const { signTypedDataAsync } = useSignTypedData()
  const { switchChainAsync } = useSwitchChain()
  const token = useSyncExternalStore(
    subscribeScheduleToken,
    () => readScheduleToken(address),
    () => null,
  )

  const mounted = useClientMounted()
  const [tab, setTab] = useState('pending')
  const [rows, setRows] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const openComposer = useSidebarStore((state) => state.setIsComponentOpen)
  const timeDialogRef = useRef(null)
  // The post whose time is being changed in the one dialog the list shares
  const movingRowRef = useRef(null)

  const load = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setError(null)
    try {
      setRows(await listScheduledPosts(token, tab))
    } catch (err) {
      if (err.status === 401) clearScheduleToken(address)
      setError(err.message || 'Could not load scheduled posts')
    } finally {
      setIsLoading(false)
    }
  }, [token, tab, address])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!rows.some((row) => row.status === 'sending')) return
    const timer = window.setInterval(load, SENDING_POLL_MS)
    return () => window.clearInterval(timer)
  }, [rows, load])

  const signIn = async () => {
    try {
      await ensureScheduleSession(address, signMessageAsync, chainId)
    } catch (err) {
      toast(err.message || 'Sign-in was declined', 'error')
    }
  }

  /* The time is inside the signature, so any other time means signing again. The same nonce goes
     into the new signature, so the old one can never publish the post a second time. */
  const signFor = async (row, scheduledAt, options) => {
    if (walletChain?.id !== row.networkId) await switchChainAsync({ chainId: row.networkId })

    const signed = await signScheduledPost({
      chainId: row.networkId,
      publicClient: getPublicClient(config, { chainId: row.networkId }),
      owner: address,
      metadata: row.metadata,
      allowComments: row.allowComments,
      scheduledAt,
      nonce: BigInt(row.forwardNonce),
      signTypedDataAsync,
      signMessageAsync,
    })
    await rescheduleScheduledPost(token, row.id, { scheduledAt, ...options, ...signed })
  }

  const changeTime = (row) => {
    movingRowRef.current = row
    // A failed post's own time has passed, so it starts from the next good one
    timeDialogRef.current?.open(row.status === 'scheduled' ? row.scheduledAt : null)
  }

  const moveTo = async (scheduledAt, timeZone) => {
    const row = movingRowRef.current
    if (!row || (row.status === 'scheduled' && row.scheduledAt === scheduledAt)) return
    setBusyId(row.id)
    try {
      await signFor(row, scheduledAt, { timeZone })
      toast(`Moved to ${formatWillSend(scheduledAt)}`, 'success')
      await load()
    } catch (err) {
      toast(isDeclined(err) ? 'Not moved: the signature was declined' : err.shortMessage || err.message || 'Could not change the time', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const postNow = async (row) => {
    setBusyId(row.id)
    try {
      await signFor(row, Math.floor(Date.now() / 1000) - POST_NOW_BACKDATE_S, { now: true, timeZone: localTimeZone() })

      const result = await deliverDueScheduledPosts(token)
      const sent = result?.sent?.find((item) => item.id === row.id)
      if (sent) trackPostPublication({ networkId: row.networkId, author: address, metadata: row.metadata, kind: 'post', txHash: sent.txHash })
      else toast('Publishing it within a minute', 'info')

      await load()
    } catch (err) {
      toast(isDeclined(err) ? 'Not sent: the signature was declined' : err.shortMessage || err.message || 'Could not publish it now', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const act = async (row, run) => {
    setBusyId(row.id)
    try {
      await run()
      await load()
    } catch (err) {
      toast(err.message || 'That did not work', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const cancel = (row) => act(row, () => cancelScheduledPost(token, row.id))
  const remove = (row) => act(row, () => cancelScheduledPost(token, row.id, { purge: true }))

  // The server knows no wallet, so what to say waits for the browser
  if (!mounted) return <ContentSpinner />

  if (!isConnected || !address) {
    return (
      <EmptyState icon={CalendarDotsIcon} align="center" size="lg">
        Connect your wallet to see your scheduled posts.
      </EmptyState>
    )
  }

  if (!token) {
    return (
      <EmptyState
        icon={CalendarDotsIcon}
        align="center"
        size="lg"
        action={
          <button type="button" className={styles.signIn} onClick={signIn}>
            Sign in
          </button>
        }
      >
        Sign once to see and manage the posts you have scheduled.
      </EmptyState>
    )
  }

  return (
    <div className={styles.container}>
      <nav className={styles.tabs} aria-label="Scheduled posts">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={clsx(styles.tabs__tab, { [styles['tabs__tab--active']]: tab === item.key })}
            aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {error && <p className={styles.error}>{error}</p>}

      {isLoading && rows.length === 0 && <PageLoader />}

      {!isLoading && !error && rows.length === 0 && (
        <EmptyState
          icon={CalendarDotsIcon}
          align="center"
          size="lg"
          className={styles.empty}
          action={
            tab === 'pending' && (
              <button type="button" className={styles.signIn} onClick={() => openComposer(true)}>
                Write a post
              </button>
            )
          }
        >
          {tab === 'pending' ? 'Nothing scheduled yet. Write a post, then tap the calendar to choose when it goes out.' : 'No scheduled posts have gone out yet.'}
        </EmptyState>
      )}

      <div className={styles.feed}>
        {rows.map((row) => {
          const chain = appChains.find((item) => item.id === Number(row.networkId))
          const state = stateOf(row)
          const Icon = state.Icon
          const pending = row.status === 'scheduled'
          const canMove = (pending || row.status === 'failed') && Boolean(row.forwardNonce)
          const text = textOf(row)
          const media = mediaOf(row)
          const explorer = chain?.blockExplorers?.default?.url
          const busy = busyId === row.id

          return (
            <article key={row.id} className={styles.row}>
              <header className={styles.row__meta}>
                <span className={styles.row__when}>
                  <time dateTime={new Date(row.scheduledAt * 1000).toISOString()}>
                    {row.status === 'sent' && row.sentAt ? `Sent ${formatWillSend(row.sentAt)}` : formatWillSend(row.scheduledAt)}
                  </time>
                  {pending && <span className={styles.row__left}>{formatFromNow(row.scheduledAt)}</span>}
                </span>
                <span className={styles.row__chain}>{chain?.name || `Network ${row.networkId}`}</span>
              </header>

              {text && <div className={styles.row__text} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />}
              {media.length > 0 && (
                <div className={styles.row__media}>
                  <MediaGallery data={media} />
                </div>
              )}

              <footer className={styles.row__footer}>
                <span className={clsx(styles.row__state, styles[`row__state--${state.key}`])}>
                  <Icon size={16} color="currentColor" />
                  {state.label}
                </span>

                <div className={styles.row__actions}>
                  {canMove && (
                    <>
                      <button type="button" onClick={() => changeTime(row)} disabled={busy}>
                        {busy ? 'Signing…' : 'Change time'}
                      </button>
                      <button type="button" onClick={() => postNow(row)} disabled={busy}>
                        Post now
                      </button>
                    </>
                  )}
                  {pending && (
                    <button type="button" className={styles['row__action--danger']} onClick={() => cancel(row)} disabled={busy}>
                      Cancel
                    </button>
                  )}
                  {row.txHash && explorer && (
                    <a href={`${explorer.replace(/\/+$/, '')}/tx/${row.txHash}`} target="_blank" rel="noreferrer">
                      Transaction <ArrowSquareOutIcon size={14} />
                    </a>
                  )}
                  {!pending && row.status !== 'sending' && (
                    <button type="button" onClick={() => remove(row)} disabled={busy}>
                      Remove
                    </button>
                  )}
                </div>
              </footer>
            </article>
          )
        })}
      </div>

      <SchedulePostDialog ref={timeDialogRef} title="Change time" onConfirm={moveTo} />
    </div>
  )
}
