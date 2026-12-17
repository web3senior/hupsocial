'use client'

/**
 * @file app/admin/island-seasons/_components/PetsCard.jsx
 * @description Penny's pet shop for the admin (lib/islandPets.js): the Super Legendary seal's
 * supply, how many are owned and how many open quotes hold one, and a field to change the supply.
 * Lowering it below the seals already owned only stops new sales; nobody loses a seal.
 */

import { useState } from 'react'
import useSWR from 'swr'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const PETS_KEY = '/api/v1/admin/island-pets'

/** @param {{ adminPass: object }} props */
export default function PetsCard({ adminPass }) {
  const { data, error, mutate } = useSWR(PETS_KEY, adminPass.adminFetch)
  const [supply, setSupply] = useState('')
  const [busy, setBusy] = useState(false)
  const seal = data?.seal
  const next = supply.trim() === '' ? null : Number(supply)
  const valid = next !== null && Number.isInteger(next) && next >= 0 && next <= 1000 && next !== seal?.supply

  const save = async (event) => {
    event.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      const response = await fetch(PETS_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify({ action: 'sealSupply', supply: next }),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      setSupply('')
      toast(`Seal supply is now ${result.data.seal.supply}`, 'success')
    } catch (failure) {
      toast(failure.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Pet shop</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !seal ? (
        <ContentSpinner />
      ) : (
        <>
          <p className={styles.admin__lead}>
            The Harbour Seal is Super Legendary: 100 LYX on LUKSO, and only as many on the island as the supply below. Open quotes hold a seal while they last. Lowering the supply below the seals owned only stops new sales.
          </p>
          <div className={styles.admin__stats}>
            <span className={styles.admin__stat}>Supply {seal.supply}</span>
            <span className={styles.admin__stat}>{seal.owned} owned</span>
            <span className={styles.admin__stat}>{seal.held} held by quotes</span>
            <span className={styles.admin__stat}>{seal.left} left</span>
          </div>
          <form className={styles.admin__actions} style={{ justifyContent: 'flex-start' }} onSubmit={save}>
            <label className={styles.admin__field}>
              <span>Seal supply</span>
              <input className={styles.admin__input} value={supply} onChange={(event) => setSupply(event.target.value)} inputMode="numeric" placeholder={String(seal.supply)} aria-label="How many seals there may be" />
            </label>
            <button type="submit" className={styles.admin__primary} disabled={busy || !valid}>
              {busy ? <Spinner size={14} label="Saving" /> : 'Save supply'}
            </button>
          </form>
        </>
      )}
    </section>
  )
}
