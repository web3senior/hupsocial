'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { PageLoader, Spinner } from '@/components/Loading'
import { ASSISTANT_NAME } from '@/config/hupi'
import { MAX_SWAP_FEE_BPS, swapFeeBpsFromPercent } from '@/config/swap'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const ENDPOINT = '/api/v1/admin/swap-fee'
const percentOf = (bps) => String(bps / 100)
const LIMIT = `${percentOf(MAX_SWAP_FEE_BPS)}%`

/**
 * Hup's fee on swaps between ETH and LYX: the rate, and the treasury it is paid to.
 * @param {{ adminFetch: (url: string) => Promise<any>, pass: object|null }} props
 */
export default function SwapFeeSection({ adminFetch, pass }) {
  const inputRef = useRef(null)
  const [fee, setFee] = useState(null)
  const [draft, setDraft] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [invalid, setInvalid] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    adminFetch(ENDPOINT)
      .then(setFee)
      .catch((err) => setError(err.message))
  }, [adminFetch])

  const save = async (event) => {
    event.preventDefault()
    if (isSaving) return
    setIsSaved(false)
    setError(null)
    const bps = swapFeeBpsFromPercent(draft ?? percentOf(fee.bps))
    if (bps === null) {
      setInvalid(`Enter a percentage from 0 to ${percentOf(MAX_SWAP_FEE_BPS)}, with up to two decimals.`)
      inputRef.current?.focus()
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(pass) },
        body: JSON.stringify({ bps }),
      })
      const json = await response.json()
      if (!response.ok || !json.success) throw new Error(json.error || 'Could not save the swap fee')
      setFee(json.data)
      setDraft(null)
      setIsSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Swap Fee</h2>
        <p className={styles['admin-contracts__subtitle']}>
          What Hup takes from every swap between ETH and LYX, on the swap page and in {ASSISTANT_NAME}. It is paid in ETH on Ethereum, and members see it
          before they confirm.
        </p>
      </header>

      {!fee && !error && <PageLoader />}

      {fee && (
        <form className={styles['admin-contracts__card']} onSubmit={save} noValidate>
          <div className={styles['admin-contracts__details']}>
            <div className={styles['admin-contracts__detail-row']}>
              <span className={styles['admin-contracts__detail-label']}>Current fee</span>
              <div className={styles['admin-contracts__detail-value']}>{fee.bps > 0 ? `${percentOf(fee.bps)}%` : 'Off'}</div>
            </div>
            <div className={styles['admin-contracts__detail-row']}>
              <span className={styles['admin-contracts__detail-label']}>Paid to (Hup Island treasury)</span>
              <div className={styles['admin-contracts__detail-value']}>{fee.recipient ?? 'Not set'}</div>
            </div>
          </div>

          {!fee.recipient && (
            <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--warning'])}>
              This server has no island treasury, so no fee is charged. Set ISLAND_TREASURY_ADDRESS or DECORATIONS_TREASURY_ADDRESS.
            </div>
          )}

          <div className={styles['admin-contracts__input-group']}>
            <label className={styles['admin-contracts__detail-label']} htmlFor="admin-swap-fee">
              New fee in percent
            </label>
            <input
              ref={inputRef}
              id="admin-swap-fee"
              name="fee"
              className={styles['admin-contracts__input']}
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              aria-invalid={invalid ? true : undefined}
              aria-describedby="admin-swap-fee-hint"
              value={draft ?? percentOf(fee.bps)}
              onChange={(event) => {
                setDraft(event.target.value)
                setInvalid(null)
                setIsSaved(false)
              }}
            />
            <span id="admin-swap-fee-hint" className={styles['admin-contracts__hint']}>
              From 0 to {LIMIT}. 0 turns the fee off. New swaps use it right away; a form that is already open keeps the fee it is showing.
            </span>
          </div>

          <div className={styles['admin-contracts__actions']}>
            <button type="submit" disabled={isSaving} className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}>
              {isSaving ? <Spinner size={14} label="Saving" /> : 'Save fee'}
            </button>
          </div>
        </form>
      )}

      <div role="status">
        {(invalid || error) && (
          <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{invalid ?? error}</div>
        )}
        {isSaved && (
          <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--success'])}>
            {fee.bps > 0 ? `Saved. Swaps now pay ${percentOf(fee.bps)}%.` : 'Saved. Swaps are free of Hup’s fee.'}
          </div>
        )}
      </div>
    </section>
  )
}
