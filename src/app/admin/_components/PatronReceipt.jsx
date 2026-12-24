'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { appChains } from '@/config/contracts'
import { usePatronSettings } from '@/hooks/usePatronSettings'
import { patronCents, patronDollars } from '@/lib/patrons'
import styles from '../page.module.scss'

const networks = appChains.filter((chain) => !chain.testnet)

/** Credits a transfer from any wallet to a supporter's profile, or edits a recorded `receipt`. */
export default function PatronReceipt({ receipt, onSaved, onClose }) {
  const { wallet, data, save, saving, error } = usePatronSettings()
  const [recipient, setRecipient] = useState(receipt?.wallet ?? '')
  const [networkId, setNetworkId] = useState(Number(receipt?.network_id ?? networks[0].id))
  const [txHash, setTxHash] = useState(receipt?.tx_hash ?? '')
  const [usd, setUsd] = useState(receipt?.usd_cents != null ? String(receipt.usd_cents / 100) : '')
  const [show, setShow] = useState(false)
  const [saved, setSaved] = useState(null)
  // The donor confirmed this value at checkout, so the server keeps it whatever is sent.
  const quoted = Boolean(receipt?.quote_id)
  const cents = quoted ? 0 : patronCents(Number(usd))
  const disabled = !wallet || saving || !data?.available

  async function submit(event) {
    event.preventDefault()
    setSaved(null)
    const value = { recipient: recipient.trim(), networkId, txHash: txHash.trim(), cents, show }
    const result = await save('receipt', value)
    if (!result) return
    setSaved(result)
    onSaved({ ...value, wallet: result.wallet, cents: result.cents })
    if (receipt) return
    setTxHash('')
    setUsd('')
  }

  return (
    <form id="patron-receipt" className={styles['admin-contracts__card']} onSubmit={submit}>
      <h3 className={styles['admin-contracts__card-title']}>{receipt ? 'Edit contribution' : 'Add a contribution manually'}</h3>
      <p>
        {receipt
          ? 'Change the profile this transfer counts toward, or correct its USD value.'
          : 'For donations sent from another wallet. Hup checks that the transfer reached the Patrons treasury, then counts it toward the profile you enter. A transfer that is already recorded moves to that profile.'}
      </p>
      <label className={styles['admin-contracts__input-group']}>
        Profile to credit
        <input
          className={styles['admin-contracts__input']}
          value={recipient}
          onChange={(event) => setRecipient(event.target.value)}
          placeholder="Universal Profile 0x… or @handle"
          disabled={disabled}
          required
        />
      </label>
      <label className={styles['admin-contracts__input-group']}>
        Network
        <select
          className={styles['admin-contracts__input']}
          value={networkId}
          onChange={(event) => setNetworkId(Number(event.target.value))}
          disabled={disabled || Boolean(receipt)}
        >
          {networks.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className={styles['admin-contracts__input-group']}>
        Transaction hash
        <input
          className={styles['admin-contracts__input']}
          value={txHash}
          onChange={(event) => setTxHash(event.target.value)}
          placeholder="0x…"
          pattern="\s*0x[0-9a-fA-F]{64}\s*"
          title="0x followed by 64 characters"
          disabled={disabled || Boolean(receipt)}
          required
        />
      </label>
      <label className={styles['admin-contracts__input-group']}>
        {quoted ? 'Value in USD (confirmed by the donor at checkout)' : 'Value in USD when it was sent (leave empty to keep a recorded value)'}
        <input
          className={styles['admin-contracts__input']}
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          value={usd}
          onChange={(event) => setUsd(event.target.value)}
          disabled={disabled || quoted}
        />
      </label>
      <label>
        <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} disabled={disabled} />{' '}
        The supporter asked to show their amounts. This makes all of this profile&apos;s contributions and transaction links public.
      </label>
      <div className={styles['admin-contracts__actions']}>
        <button
          className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
          disabled={disabled || cents === null}
        >{saving ? 'Signing…' : receipt ? 'Save changes' : 'Save contribution'}</button>
        {receipt && (
          <button type="button" className={styles['admin-contracts__button']} disabled={saving} onClick={onClose}>
            {saved ? 'Done' : 'Cancel'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {saved && (
        <p role="status">
          {patronDollars(saved.cents)} credited to {saved.wallet}. Their total is now {patronDollars(saved.total)}.
          {!saved.visible && ' Their amounts are hidden, so the total will not show on /patrons until they choose to share it.'}
          {!saved.listed && ' They have no gold badge yet. Give them Funding Member below to list them under Our patrons.'}
        </p>
      )}
    </form>
  )
}
