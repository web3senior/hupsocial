'use client'

import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { PageLoader, Spinner } from '@/components/Loading'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const countFormat = new Intl.NumberFormat('en')
const SUBJECT_MAX = 150
const BODY_MAX = 10000

/**
 * Email to users: an announcement to everyone who verified an email and kept email notifications
 * on. Send a test copy to yourself first; sending to everyone asks once more before it goes.
 * @param {{ adminFetch: (url: string) => Promise<any>, pass: object|null }} props
 */
export default function EmailSection({ adminFetch, pass }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState(null)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [testTo, setTestTo] = useState('')
  const [sending, setSending] = useState(null) // null | 'test' | 'all'
  const [confirming, setConfirming] = useState(false)
  const [result, setResult] = useState(null)

  const read = useCallback(
    () =>
      adminFetch('/api/v1/admin/email')
        .then((data) => {
          setInfo(data)
          setError(null)
        })
        .catch((err) => setError(err.message)),
    [adminFetch],
  )

  useEffect(() => {
    read()
  }, [read])

  const ready = subject.trim() && body.trim() && !sending

  const send = async (mode) => {
    setSending(mode)
    setResult(null)
    setError(null)
    try {
      const response = await fetch('/api/v1/admin/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(pass) },
        body: JSON.stringify({ subject, body, ...(mode === 'test' ? { testTo } : {}) }),
      })
      const json = await response.json()
      if (!response.ok || !json.success) throw new Error(json.error || 'Sending failed')
      setResult(json.data)
      if (mode === 'all') {
        setSubject('')
        setBody('')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(null)
      setConfirming(false)
    }
  }

  const recipients = info?.recipients ?? 0

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Email</h2>
        <p className={styles['admin-contracts__subtitle']}>
          Send an announcement by email. It only goes to users who verified an email and kept email notifications on, and
          every mail says where to turn them off. Send a test to yourself first.
        </p>
        {error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{error}</div>}
      </header>

      {!info && !error ? (
        <PageLoader />
      ) : (
        <>
          <div className={styles['admin-contracts__stats']}>
            <div className={styles['admin-contracts__stat']}>
              <span className={styles['admin-contracts__stat-value']}>{countFormat.format(recipients)}</span>
              <span className={styles['admin-contracts__stat-label']}>Recipients</span>
              <span className={styles['admin-contracts__stat-hint']}>Verified email, notifications on</span>
            </div>
            <div className={styles['admin-contracts__stat']}>
              <span className={styles['admin-contracts__stat-value']}>{info?.smtp ? 'Ready' : 'Off'}</span>
              <span className={styles['admin-contracts__stat-label']}>SMTP</span>
              <span className={styles['admin-contracts__stat-hint']}>{info?.smtp ? 'Mail will be delivered' : 'Not configured: mail is only logged'}</span>
            </div>
          </div>

          <div className={styles['admin-contracts__card']}>
            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="admin-email-subject">Subject</label>
              <input
                id="admin-email-subject"
                className={styles['admin-contracts__input']}
                value={subject}
                maxLength={SUBJECT_MAX}
                placeholder="What's new on Hup"
                onChange={(event) => setSubject(event.target.value)}
              />
            </div>

            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="admin-email-body">Message</label>
              <textarea
                id="admin-email-body"
                className={clsx(styles['admin-contracts__input'], styles['admin-contracts__input--textarea'])}
                value={body}
                maxLength={BODY_MAX}
                rows={10}
                placeholder={'Plain text. Leave a blank line between paragraphs.'}
                onChange={(event) => setBody(event.target.value)}
              />
            </div>

            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="admin-email-test">Test address</label>
              <div className={styles['admin-contracts__field-row']}>
                <input
                  id="admin-email-test"
                  type="email"
                  className={styles['admin-contracts__input']}
                  value={testTo}
                  placeholder="you@example.org"
                  onChange={(event) => setTestTo(event.target.value)}
                />
                <button
                  type="button"
                  className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                  disabled={!ready || !testTo.trim()}
                  onClick={() => send('test')}
                >
                  {sending === 'test' ? <Spinner size={14} label="Sending test" /> : 'Send test'}
                </button>
              </div>
            </div>

            <div className={styles['admin-contracts__actions']}>
              {confirming ? (
                <>
                  <button type="button" className={styles['admin-contracts__button']} disabled={!ready} onClick={() => send('all')}>
                    {sending === 'all' ? (
                      <>
                        <Spinner size={14} label="Sending" /> Sending…
                      </>
                    ) : (
                      `Yes, email ${countFormat.format(recipients)} users`
                    )}
                  </button>
                  <button
                    type="button"
                    className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                    disabled={Boolean(sending)}
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className={styles['admin-contracts__button']} disabled={!ready || recipients === 0} onClick={() => setConfirming(true)}>
                  Email all users
                </button>
              )}
            </div>

            {result && (
              <p className={styles['admin-contracts__hint']}>
                {result.test
                  ? `Test sent to ${testTo.trim()}.`
                  : `Sent to ${countFormat.format(result.sent)} of ${countFormat.format(result.total)} users.${result.failed > 0 ? ` ${countFormat.format(result.failed)} failed (see the server log).` : ''}`}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
