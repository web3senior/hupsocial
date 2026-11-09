'use client'

import { useRef, useState } from 'react'
import useSWRInfinite from 'swr/infinite'
import { Spinner } from '@/components/Loading'
import { useLaunchpadSession } from '@/hooks/launchpad/useLaunchpadSession'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { isLaunchCreator, UPDATE_MAX_CHARS } from '@/lib/launchpad/retentionPolicy'
import { timeAgo } from '@/lib/launchpad/format'
import styles from './CoinUpdates.module.scss'

export default function CoinUpdates({ launch }) {
  const { wallet, session, signingIn, signIn, request } = useLaunchpadSession()
  const url = `/api/v1/launchpad/${launch.token}/updates`
  const { data, error: loadError, isLoading, isValidating, size, setSize, mutate } = useSWRInfinite((index, previous) => {
    if (previous && !previous.hasMore) return null
    return index ? `${url}?before=${previous.updates.at(-1).id}` : url
  }, fetchData, { refreshInterval: 30_000 })
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const requestKey = useRef(null)
  const creator = isLaunchCreator(launch, wallet)

  const post = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (!session) {
        await signIn()
        return
      }
      requestKey.current ??= crypto.randomUUID()
      await request(url, { method: 'POST', body: JSON.stringify({ body, requestKey: requestKey.current }) })
      requestKey.current = null
      setBody('')
      await mutate()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id) => {
    setBusy(true)
    setError('')
    try {
      await request(url, { method: 'DELETE', body: JSON.stringify({ id }) })
      await mutate()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.updates} aria-label="Creator updates">
      <h2 className={styles.updates__title}>From the creator</h2>
      <p className={styles.updates__note}>Only the launch creator can publish here. Announcements are the creator’s statements, not endorsements by Hup.</p>
      {creator && (
        <form className={styles.updates__composer} onSubmit={post}>
          <label htmlFor="creator-update-body">Post an update</label>
          <textarea id="creator-update-body" value={body} maxLength={UPDATE_MAX_CHARS} rows={4} disabled={busy || signingIn} onChange={(event) => {
            setBody(event.target.value)
            requestKey.current = null
          }} placeholder="Share progress, releases or plans with your followers…" />
          <div className={styles.updates__actions}>
            <span>{body.length}/{UPDATE_MAX_CHARS} · One update per hour</span>
            <button type="submit" className={styles.updates__button} disabled={busy || signingIn || Boolean(session && !body.trim())}>
              {busy || signingIn ? <Spinner size={16} label="Publishing update" /> : session ? 'Publish update' : 'Sign in to publish'}
            </button>
          </div>
        </form>
      )}
      {(error || loadError) && <p role="alert">{error || loadError.message} <button type="button" onClick={() => mutate()}>Retry</button></p>}
      {isLoading ? <Spinner size={20} label="Loading creator updates" /> : !data?.[0]?.updates.length && !loadError ? <p>No creator updates yet.</p> : null}
      <ol className={styles.updates__list}>
        {data?.flatMap((page) => page.updates).map((update) => (
          <li className={styles.updates__item} key={update.id}>
            <div className={styles.updates__actions}>
              <strong>Creator · ${launch.symbol}</strong>
              <time dateTime={new Date(update.createdAt).toISOString()}>{timeAgo(update.createdAt)}</time>
            </div>
            <p className={styles.updates__body}>{update.body}</p>
            {creator && session && <button type="button" className={styles.updates__button} disabled={busy} onClick={() => remove(update.id)}>Remove update</button>}
          </li>
        ))}
      </ol>
      {data?.at(-1)?.hasMore && <button type="button" className={styles.updates__button} disabled={isValidating} onClick={() => setSize(size + 1)}>{isValidating ? 'Loading…' : 'Older updates'}</button>}
    </section>
  )
}
