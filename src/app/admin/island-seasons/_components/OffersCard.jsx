'use client'

/**
 * @file app/admin/island-seasons/_components/OffersCard.jsx
 * @description Escrowed island offers for the admin (lib/islandOffers.js): the HupIslandOffers
 * contract on LUKSO, which holds every offer's LYX until the owner accepts, declines, the buyer
 * withdraws or it expires. It's deployed from deploy.html with this server's signer address (shown
 * here, from ISLAND_OFFERS_SIGNER_KEY), then its address is set here. The owner wallet can pause
 * new offers and accepts, change the fee for new offers and rotate the signer.
 */

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatEther } from 'viem'
import { lukso } from 'wagmi/chains'
import { switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import offersArtifact from '@/abis/HupIslandOffers.deploy.json'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const MARKET_KEY = '/api/v1/admin/island-market'
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })

/** @param {{ adminPass: object, config: object, address?: string, chain?: { id: number } }} props */
export default function OffersCard({ adminPass, config, address, chain }) {
  const { data, error, mutate } = useSWR(MARKET_KEY, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)
  const [existing, setExisting] = useState('')
  const [newFee, setNewFee] = useState('')
  const offers = data?.offers
  const contract = offers?.contract
  const isOwner = Boolean(contract && address?.toLowerCase() === contract.owner)
  const signerMatches = Boolean(contract && offers.signer && contract.signer === offers.signer)

  const run = async (label, work, done) => {
    setBusy(label)
    try {
      await work()
      toast(done, 'success')
    } catch (failure) {
      toast(failure?.shortMessage || failure?.message || 'Something went wrong', 'error')
    } finally {
      setBusy(null)
    }
  }

  const saveAddress = async (next) => {
    const response = await fetch(MARKET_KEY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
      body: JSON.stringify({ action: 'offersAddress', address: next }),
    })
    const result = await response.json()
    if (!result.success) throw new Error(result.error || 'Could not save')
    await mutate(result.data, { revalidate: false })
  }

  const call = (label, functionName, args, done) =>
    run(
      label,
      async () => {
        if (chain?.id !== lukso.id) await switchChain(config, { chainId: lukso.id })
        const hash = await writeContract(config, { address: offers.address, abi: offersArtifact.abi, functionName, args, chainId: lukso.id })
        await waitForTransactionReceipt(config, { chainId: lukso.id, hash })
        await mutate()
      },
      done,
    )

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Island offers (escrow)</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : !offers?.address ? (
        <>
          <p className={styles.admin__lead}>
            Offers on islands hold their LYX in the HupIslandOffers contract on LUKSO until the owner accepts (and is paid at once), declines, the buyer withdraws or the offer expires. Deploy it
            from deploy.html with this server&apos;s signer as <code>signer_</code>, then set its address here. Until then nobody can make an offer.
          </p>
          <p className={styles.admin__lead}>
            Signer: {offers?.signer ? <code>{offers.signer}</code> : <strong>not set. Add ISLAND_OFFERS_SIGNER_KEY to the server&apos;s env and restart.</strong>}
          </p>
          <form
            className={styles.admin__actions}
            style={{ justifyContent: 'flex-start' }}
            onSubmit={(event) => {
              event.preventDefault()
              run('existing', () => saveAddress(existing.trim()), 'Offers contract set. Island offers are open.')
            }}
          >
            <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={existing} onChange={(event) => setExisting(event.target.value)} placeholder="HupIslandOffers address (0x…)" spellCheck={false} aria-label="Offers contract" />
            <button type="submit" className={styles.admin__primary} disabled={Boolean(busy) || !ADDRESS_RE.test(existing.trim())}>
              {busy === 'existing' ? <Spinner size={14} label="Saving" /> : 'Use it'}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className={styles.admin__stats}>
            <div className={styles.admin__stat}>
              <strong>{offers.open}</strong>
              <span>open offers</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{lyx.format(Number(formatEther(BigInt(offers.heldWei))))} LYX</strong>
              <span>held in escrow</span>
            </div>
          </div>
          <p className={styles.admin__lead}>
            Contract {offers.address}
            {contract
              ? ` (v${contract.version}): fee ${contract.feeBps / 100}% on new offers, paid to ${contract.treasury}. Owner ${contract.owner}${isOwner ? ' (this wallet)' : ''}.`
              : ': could not be read from LUKSO right now.'}
            {contract?.paused && <strong> Paused: no new offers or accepts.</strong>}
          </p>
          {contract && !signerMatches && (
            <p className={styles.admin__error}>
              The contract&apos;s signer is {contract.signer}, but this server signs as {offers.signer ?? 'nothing (no key set)'}. Owners can&apos;t accept or decline until they match.
            </p>
          )}
          {contract && isOwner && (
            <div className={styles.admin__grid}>
              <form
                className={styles.admin__actions}
                style={{ justifyContent: 'flex-start' }}
                onSubmit={(event) => {
                  event.preventDefault()
                  call('fee', 'setFee', [Math.round(Number(newFee) * 100)], 'Fee changed for new offers')
                }}
              >
                <input className={styles.admin__input} inputMode="decimal" value={newFee} onChange={(event) => setNewFee(event.target.value)} placeholder={`Fee % (now ${contract.feeBps / 100})`} aria-label="New fee in percent" />
                <button type="submit" className={styles.admin__secondary} disabled={Boolean(busy) || newFee === '' || !(Number(newFee) >= 0 && Number(newFee) <= 10)}>
                  {busy === 'fee' ? <Spinner size={14} label="Saving" /> : 'Set fee'}
                </button>
              </form>
              <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
                <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => call('pause', 'setPaused', [!contract.paused], contract.paused ? 'Offers are open again' : 'Offers paused')}>
                  {busy === 'pause' ? <Spinner size={14} label="Saving" /> : contract.paused ? 'Unpause' : 'Pause offers'}
                </button>
                {!signerMatches && offers.signer && (
                  <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => call('signer', 'setSigner', [offers.signer], 'Signer updated')}>
                    {busy === 'signer' ? <Spinner size={14} label="Saving" /> : 'Use this server’s signer'}
                  </button>
                )}
              </div>
            </div>
          )}
          {contract && !isOwner && <p className={styles.admin__muted}>Connect the owner wallet to pause, change the fee or rotate the signer.</p>}
          <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
            <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => run('off', () => saveAddress(''), 'Island offers are off')}>
              Turn offers off
            </button>
          </div>
        </>
      )}
    </section>
  )
}
