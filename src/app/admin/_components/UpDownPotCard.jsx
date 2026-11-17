'use client'

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection, useSendTransaction, useSignMessage, useSwitchChain } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { formatEther } from 'viem'
import { config } from '@/config/wagmi'
import { monthName, potPayoutMessage } from '@/config/updownPot'
import { requestAuthNonce } from '@/lib/api'
import { toast } from '@/components/NextToast'
import styles from '../page.module.scss'

const CHAIN_ID = 42
const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const lyx = (wei) => `${Number(formatEther(BigInt(wei))).toLocaleString(undefined, { maximumFractionDigits: 4 })} LYX`
const short = (account) => `${account.slice(0, 6)}…${account.slice(-4)}`
const fetcher = (url) =>
  fetch(url, { cache: 'no-store' })
    .then((response) => response.json())
    .then((body) => (body?.success ? body.data : Promise.reject(new Error(body?.error || 'Could not load the pot'))))

/**
 * Pays the Up or Down monthly pot. Shows the closed month's winners and prizes as the server works
 * them out from the chain; "Pay" sends the prize from the connected admin wallet, then a signature
 * records it so the page shows the winner as paid with the transaction. The LYX comes from the
 * admin wallet, so withdraw fees first.
 */
export default function UpDownPotCard() {
  const { address, chain: walletChain, chainId } = useConnection()
  const switchChain = useSwitchChain({ config })
  const { mutateAsync: sendTransactionAsync } = useSendTransaction()
  const { signMessageAsync } = useSignMessage()
  const [month, setMonth] = useState('previous')
  const [busy, setBusy] = useState(null)
  const { data, error, mutate } = useSWR(`/api/v1/updown/leaderboard?month=${month}`, fetcher)

  const isAdmin = Boolean(address && ADMIN_WALLET && address.toLowerCase() === ADMIN_WALLET)
  const paid = new Map((data?.payouts || []).map((payout) => [payout.rank, payout]))
  const winners = (data?.standings || []).filter((row) => row.prize)
  const explorer = config.chains.find((item) => item.id === CHAIN_ID)?.blockExplorers?.default?.url?.replace(/\/$/, '')
  const button = (variant) => clsx(styles['admin-contracts__button'], styles[`admin-contracts__button--${variant}`])

  const pay = async (row) => {
    setBusy(row.rank)
    try {
      if (walletChain?.id !== CHAIN_ID) await switchChain.mutateAsync({ chainId: CHAIN_ID })
      const txHash = await sendTransactionAsync({ to: row.account, value: BigInt(row.prize), chainId: CHAIN_ID })
      const receipt = await waitForTransactionReceipt(config, { hash: txHash, chainId: CHAIN_ID })
      if (receipt.status !== 'success') throw new Error('The payment reverted')

      // Paid onchain; now record it so the page shows it
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Paid, but could not start the signature to record it. Use "Record" with the transaction.')
      const fields = { month: data.month, rank: row.rank, account: row.account, amount: row.prize, txHash }
      const signature = await signMessageAsync({ message: potPayoutMessage({ ...fields, nonce }) })
      const response = await fetch('/api/v1/admin/updown-pot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, nonce, signature, chainId: chainId ?? CHAIN_ID }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success) throw new Error(result.error || 'Paid, but recording it failed')
      toast(`Paid #${row.rank} ${lyx(row.prize)}`, 'success')
      await mutate()
    } catch (err) {
      if (!/rejected|denied|cancel/i.test(err?.shortMessage || err?.message || '')) toast(err.shortMessage || err.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={styles['admin-contracts__card']}>
      <div className={styles['admin-contracts__card-header']}>
        <h3 className={styles['admin-contracts__card-title']}>Monthly pot</h3>
        <span className={styles['admin-contracts__badge']}>{!data ? '…' : data.closed ? 'CLOSED' : 'RUNNING'}</span>
      </div>
      <div className={styles['admin-contracts__details']}>
        <div className={styles['admin-contracts__input-group']}>
          <label className={styles['admin-contracts__detail-label']} htmlFor="updown-pot-month">
            Month
          </label>
          <select id="updown-pot-month" className={styles['admin-contracts__input']} value={month} onChange={(event) => setMonth(event.target.value)}>
            <option value="previous">Last month</option>
            <option value="current">This month (running)</option>
          </select>
        </div>
        {error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{error.message}</div>}
        {data && (
          <>
            <div className={styles['admin-contracts__detail-row']}>
              <span className={styles['admin-contracts__detail-label']}>Month</span>
              <span className={styles['admin-contracts__detail-value']}>{monthName(data.start)} (UTC)</span>
            </div>
            <div className={styles['admin-contracts__detail-row']}>
              <span className={styles['admin-contracts__detail-label']}>Pot</span>
              <span className={styles['admin-contracts__detail-value']}>
                {lyx(data.pot)} from {data.rounds} settled rounds
              </span>
            </div>
            {winners.length === 0 && <p className={styles['admin-contracts__hint']}>No one placed: nobody reached {data.rules.minRounds} rounds with a profit.</p>}
            {winners.map((row) => {
              const payout = paid.get(row.rank)
              return (
                <div key={row.rank} className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>
                    #{row.rank} {short(row.account)} · {lyx(row.prize)}
                  </span>
                  {payout ? (
                    <a className={styles['admin-contracts__detail-value']} href={explorer ? `${explorer}/tx/${payout.txHash}` : undefined} target="_blank" rel="noreferrer">
                      Paid ↗
                    </a>
                  ) : (
                    <button type="button" className={button('primary')} disabled={!data.closed || !isAdmin || busy !== null} onClick={() => pay(row)}>
                      {busy === row.rank ? 'Paying…' : 'Pay'}
                    </button>
                  )}
                </div>
              )
            })}
            <p className={styles['admin-contracts__hint']}>
              {data.rules.potShareBps / 100}% of every settled round&apos;s pot, split {data.rules.split.join('/')} among the top {data.rules.split.length} by profit (
              {data.rules.minRounds}+ rounds). Prizes go out from the connected admin wallet{isAdmin ? '' : ' (connect the app admin wallet to pay)'}; withdraw fees
              to it first. Pay opens once the month closes.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
