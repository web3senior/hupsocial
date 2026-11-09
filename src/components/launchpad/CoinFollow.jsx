'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { CheckIcon, PlusIcon } from '@phosphor-icons/react'
import useSWR, { useSWRConfig } from 'swr'
import { Spinner } from '@/components/Loading'
import { formatCount } from '@/lib/launchpad/format'
import { useLaunchpadSession } from '@/hooks/launchpad/useLaunchpadSession'
import InfoHint from '@/components/ui/InfoHint'
import styles from './CoinFollow.module.scss'

/**
 * Follow a coin. `variant`: 'card' (with alert preferences), 'compact' (a small inline button), or
 * 'header' (the coin page's pill: a clear Follow coin / Following toggle with the follower count).
 */
export default function CoinFollow({ token, compact = false, variant = compact ? 'compact' : 'card' }) {
  const { wallet, session, signingIn, signIn, request } = useLaunchpadSession()
  const { mutate: revalidate } = useSWRConfig()
  const url = `/api/v1/launchpad/${token}/follow`
  const { data, error: loadError, isLoading, mutate } = useSWR(['launchpad-follow', token, wallet, session], () => request(url), { refreshInterval: 30_000 })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (next) => {
    setSaving(true)
    setError('')
    try {
      if (!session) {
        await signIn()
        return
      }
      const state = await request(url, { method: 'PUT', body: JSON.stringify(next) })
      await mutate(state, { revalidate: false })
      await revalidate(url)
      await revalidate((key) => Array.isArray(key) && key[0] === 'launchpad-following')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  const busy = saving || signingIn || isLoading
  if (variant === 'header') {
    const following = Boolean(data?.following)
    return (
      <div className={styles.pill} aria-busy={busy}>
        <button
          type="button"
          className={clsx(styles.pill__button, following && styles['pill__button--on'])}
          disabled={busy || Boolean(session && loadError)}
          aria-pressed={following}
          title={following ? 'Stop following this coin' : 'Follow this coin to find it in your list and get its alerts'}
          onClick={() => save({ following: !following, updates: following ? false : true, milestones: following ? false : true })}
        >
          {busy ? (
            <Spinner size={14} label="Saving follow" />
          ) : following ? (
            <>
              <CheckIcon size={15} weight="bold" aria-hidden="true" />
              <span className={styles.pill__on}>Following</span>
              <span className={styles.pill__off}>Unfollow</span>
            </>
          ) : (
            <>
              <PlusIcon size={15} weight="bold" aria-hidden="true" />
              {!wallet ? 'Follow coin' : !session ? 'Sign in to follow' : 'Follow coin'}
            </>
          )}
        </button>
        <span className={styles.pill__count}>{data ? `${formatCount(data.count)} ${data.count === 1 ? 'follower' : 'followers'}` : ' '}</span>
        {(error || loadError) && <span className={styles.pill__error} role="alert">{error || loadError.message}</span>}
      </div>
    )
  }
  return (
    <section className={clsx(styles.follow, compact && styles['follow--compact'])} aria-label="Follow this coin" aria-busy={busy}>
      <div className={styles.follow__heading}>
        <span className={styles.follow__count}>
          {data ? `${formatCount(data.count)}${compact ? '' : ' followers'}` : compact ? '—' : 'Follow this coin'}
          {!compact && <InfoHint label="About following">
            Following saves this coin to your account. Alerts are optional, with at most one per coin per hour. Milestones require recent recorded trades
            across two hours and five traders; each milestone alerts once per coin, with at most one milestone per day.
          </InfoHint>}
        </span>
        <button type="button" className={styles.follow__button} disabled={busy || Boolean(session && loadError)} aria-pressed={Boolean(data?.following)} onClick={() => save({ following: !data?.following, updates: false, milestones: false })}>
          {busy ? <Spinner size={compact ? 12 : 16} label="Saving follow preferences" /> : compact ? data?.following ? 'Unfollow' : 'Follow' : !wallet ? 'Connect to follow' : !session ? 'Sign in to follow' : data?.following ? 'Unfollow' : 'Follow'}
        </button>
      </div>
      {!compact && session && data?.following && (
        <fieldset className={styles.follow__preferences} disabled={busy}>
          <legend>Notify me in Hup</legend>
          <label><input type="checkbox" checked={data.updates} onChange={(event) => save({ ...data, updates: event.target.checked })} /> Creator updates</label>
          <label><input type="checkbox" checked={data.milestones} onChange={(event) => save({ ...data, milestones: event.target.checked })} /> Sustained milestones & graduation</label>
        </fieldset>
      )}
      {(error || loadError) && <p role="alert">{error || loadError.message} <button type="button" onClick={() => mutate()}>Retry</button></p>}
    </section>
  )
}
