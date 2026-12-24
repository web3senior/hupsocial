'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { usePatronSettings } from '@/hooks/usePatronSettings'
import { PATRON_PURPOSE_MAX, PATRON_UPDATE_MAX } from '@/lib/patrons'
import styles from '../page.module.scss'

export default function PatronUpdates() {
  const { wallet, data, save, saving, error } = usePatronSettings()
  const [draft, setDraft] = useState(null)
  const [body, setBody] = useState('')
  const purpose = draft ?? data?.purpose ?? ''
  const disabled = !wallet || saving || !data?.updatesReady

  async function savePurpose(event) {
    event.preventDefault()
    if (await save('purpose', purpose.trim())) setDraft(null)
  }

  async function postUpdate(event) {
    event.preventDefault()
    if (await save('update', body.trim())) setBody('')
  }

  return (
    <div className={styles['admin-contracts__card']}>
      <h3 className={styles['admin-contracts__card-title']}>What contributions pay for</h3>
      {data && !data.updatesReady && <p role="status">Apply the patron updates migration to enable this.</p>}
      <form onSubmit={savePurpose}>
        <label className={styles['admin-contracts__input-group']}>
          Purpose of the current goal (shown under the progress bar, leave empty to remove)
          <input
            className={styles['admin-contracts__input']}
            maxLength={PATRON_PURPOSE_MAX}
            placeholder="Covers servers through March"
            disabled={disabled}
            value={purpose}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <div className={styles['admin-contracts__actions']}>
          <button
            className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
            disabled={disabled || purpose.trim() === data?.purpose}
          >{saving ? 'Signing…' : 'Save purpose'}</button>
        </div>
      </form>
      <form onSubmit={postUpdate}>
        <label className={styles['admin-contracts__input-group']}>
          New update on what was funded
          <input
            className={styles['admin-contracts__input']}
            maxLength={PATRON_UPDATE_MAX}
            disabled={disabled}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            required
          />
        </label>
        <div className={styles['admin-contracts__actions']}>
          <button
            className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
            disabled={disabled || !body.trim()}
          >{saving ? 'Signing…' : 'Post update'}</button>
        </div>
      </form>
      {data?.updates.length > 0 && (
        <ul>
          {data.updates.map((update) => (
            <li key={update.id}>
              <p>{update.body}</p>
              <button
                type="button"
                className={styles['admin-contracts__button']}
                aria-label={`Remove update: ${update.body}`}
                disabled={disabled}
                onClick={() => save('removeUpdate', update.id)}
              >Remove</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
