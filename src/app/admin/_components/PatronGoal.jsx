'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { usePatronSettings } from '@/hooks/usePatronSettings'
import { patronCents, patronDollars } from '@/lib/patrons'
import styles from '../page.module.scss'

export default function PatronGoal() {
  const { wallet, data, save, saving, error } = usePatronSettings()
  const [draft, setDraft] = useState(null)
  const amount = draft ?? (data?.goal ? String(data.goal / 100) : '')
  const cents = patronCents(Number(amount))
  const disabled = !wallet || saving || !data?.available

  async function update(value) {
    if (await save('goal', value)) setDraft(null)
  }

  return (
    <form
      className={styles['admin-contracts__card']}
      onSubmit={(event) => {
        event.preventDefault()
        if (cents) update(cents)
      }}
    >
      <h3 className={styles['admin-contracts__card-title']}>Patrons fundraising goal</h3>
      <p role="status">
        {data?.available && (data.goal ? `Current goal is ${patronDollars(data.goal)}.` : 'No public goal set.')}
        {data && !data.available && 'Apply the patron funding migration to enable goals.'}
      </p>
      <label className={styles['admin-contracts__input-group']}>
        Goal in USD
        <input
          className={styles['admin-contracts__input']}
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          disabled={disabled}
          value={amount}
          onChange={(event) => setDraft(event.target.value)}
          required
        />
      </label>
      <div className={styles['admin-contracts__actions']}>
        <button
          className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
          disabled={disabled || !cents || cents === data?.goal}
        >{saving ? 'Signing…' : 'Save goal'}</button>
        {Boolean(data?.goal) && (
          <button type="button" className={styles['admin-contracts__button']} disabled={disabled} onClick={() => update(0)}>
            Remove goal
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
