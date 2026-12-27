'use client'

import { useCallback, useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import clsx from 'clsx'
import { useConnection, useSignMessage } from 'wagmi'
import Profile from '@/components/Profile'
import { PageLoader, Spinner } from '@/components/Loading'
import { requestAuthNonce } from '@/lib/api'
import { formatRelativeTime } from '@/lib/collectionAuditFormat'
import { contentDecisionMessage, CONTENT_REPORT_KINDS } from '@/lib/contentReports'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from '../page.module.scss'

const countFormat = new Intl.NumberFormat('en')

const STATUSES = [
  { id: 'pending', label: 'Pending' },
  { id: 'actioned', label: 'Taken down' },
  { id: 'dismissed', label: 'Kept' },
]

/**
 * Reported intros, songs and artists. Like the posts above them: reading takes the admin pass, and
 * each decision is its own signature. Taking one down deletes it, its sound included.
 * @param {{ adminFetch: (url: string) => Promise<any> }} props
 */
export default function ContentReportsSection({ adminFetch }) {
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null)

  const read = useCallback(
    () =>
      adminFetch(`/api/v1/admin/content-reports?status=${status}&page=${page}`)
        .then((data) => {
          setState(data)
          setError(null)
        })
        .catch((err) => setError(err.message)),
    [adminFetch, status, page],
  )

  useEffect(() => {
    read().finally(() => setLoading(false))
  }, [read])

  const show = (next) => {
    setLoading(true)
    setPage(1)
    setStatus(next)
  }

  const turn = (by) => {
    setLoading(true)
    setPage((last) => last + by)
  }

  const decide = async (decision, { kind, subject }) => {
    setBusy(`${decision}:${kind}:${subject}`)
    setResult(null)
    try {
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Could not get a nonce')
      const signature = await signMessageAsync({ message: contentDecisionMessage({ decision, kind, subject, nonce }) })
      const response = await fetch('/api/v1/admin/content-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, kind, subject, signature, nonce, chainId }),
      })
      const json = await response.json()
      if (!response.ok || !json.success) throw new Error(json.error || 'Could not save the decision')
      setResult({ ok: true, text: `${decision === 'accept' ? 'Taken down' : 'Kept'} (${countFormat.format(json.data.updated)} reports).` })
      read()
    } catch (err) {
      setResult({ ok: false, text: err.shortMessage || err.message || 'Could not save the decision' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Reported intros and music</h2>
        <p className={styles['admin-contracts__subtitle']}>
          Talking intros, songs and artists people have reported. A report does nothing until you decide. Taking one down deletes it for
          good, its sound included. Either decision counts for every report of the same thing and takes one signature.
        </p>
        {error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{error}</div>}
        {result && (
          <div
            className={clsx(
              styles['admin-contracts__validation'],
              result.ok ? styles['admin-contracts__validation--success'] : styles['admin-contracts__validation--error'],
            )}
          >
            {result.text}
          </div>
        )}
      </header>

      {loading && !state && <PageLoader />}
      {state && (
        <>
          <div className={styles['admin-contracts__filters']}>
            {STATUSES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => show(id)}
                className={clsx(styles['admin-contracts__chip'], { [styles['admin-contracts__chip--active']]: status === id })}
              >
                {`${label} ${countFormat.format(state.counts[id])}`}
              </button>
            ))}
            {loading && <Spinner size={20} />}
          </div>

          <div className={styles['admin-contracts__card']}>
            {state.reports.length === 0 ? (
              <p className={styles['admin-contracts__empty']}>No reports here.</p>
            ) : (
              <ul className={styles['admin-contracts__list']}>
                {state.reports.map((report) => (
                  <li key={report.id} className={clsx(styles['admin-contracts__list-row'], styles['admin-contracts__list-row--stacked'])}>
                    <div className={styles['admin-contracts__entry-head']}>
                      <span className={styles['admin-contracts__badge']}>{CONTENT_REPORT_KINDS[report.kind] ?? report.kind}</span>
                      <span className={styles['admin-contracts__badge']}>{report.category_name ?? 'Uncategorized'}</span>
                      {report.reports > 1 && (
                        <span className={styles['admin-contracts__detail-label']}>{countFormat.format(report.reports)} reports</span>
                      )}
                      <span className={styles['admin-contracts__detail-label']}>
                        {formatRelativeTime(new Date(report.created_at * 1000)) ?? '—'}
                      </span>
                    </div>

                    {report.reason && <p className={styles['admin-contracts__entry-body']}>“{report.reason}”</p>}

                    <blockquote className={styles['admin-contracts__entry-quote']}>
                      {report.about ? (
                        <>
                          <Profile creator={report.about.owner} variant="fullWithoutTime" size={24} hoverCard={false} />
                          {report.about.picture && <Image src={resolveStorageImageUrl(report.about.picture, { width: 512 })} alt="Its picture" width={96} height={96} unoptimized />}
                          {report.about.title && <strong>{report.about.title}</strong>}
                          {report.about.text && <p className={styles['admin-contracts__entry-body']}>{report.about.text}</p>}
                          {report.about.sound && <audio controls preload="none" src={report.about.sound} />}
                          <Link className={styles['admin-contracts__detail-label']} href={report.about.href}>
                            Open
                          </Link>
                        </>
                      ) : (
                        <p className={styles['admin-contracts__entry-body']}>This is not there any more.</p>
                      )}
                    </blockquote>

                    <div className={styles['admin-contracts__entry-head']}>
                      <span className={styles['admin-contracts__detail-label']}>Reported by</span>
                      <Profile creator={report.reporter_address} variant="fullWithoutTime" size={24} hoverCard={false} />
                    </div>

                    {report.about && (
                      <div className={styles['admin-contracts__entry-head']}>
                        {[
                          { decision: 'accept', label: 'Take down', look: 'primary', done: 'actioned' },
                          { decision: 'dismiss', label: 'Keep', look: 'secondary', done: 'dismissed' },
                        ].map(({ decision, label, look, done }) => (
                          <button
                            key={decision}
                            type="button"
                            className={clsx(styles['admin-contracts__button'], styles[`admin-contracts__button--${look}`])}
                            onClick={() => decide(decision, report)}
                            disabled={!address || busy !== null || report.status === done}
                          >
                            {busy === `${decision}:${report.kind}:${report.subject}` ? 'Signing…' : label}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {(page > 1 || state.hasMore) && (
            <div className={styles['admin-contracts__actions']}>
              <button
                type="button"
                className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                onClick={() => turn(-1)}
                disabled={loading || page === 1}
              >
                Newer
              </button>
              <button
                type="button"
                className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                onClick={() => turn(1)}
                disabled={loading || !state.hasMore}
              >
                Older
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
