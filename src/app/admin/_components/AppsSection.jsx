'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { useConnection, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { isAddress } from 'viem'
import appsAbi from '@/abis/HupApps.json'
import { config, CONTRACTS } from '@/config/wagmi'
import { APP_REVIEWER } from '@/lib/roles'
import { describeWalletError } from '@/lib/walletErrors'
import { RoleEditor } from './RolesSection'
import styles from '../page.module.scss'

/**
 * Apps Section
 * Who reviews apps, and HupApps, the contract they used to be listed on:
 * it takes no new apps from Hup, but still holds the fees it collected.
 * @param {object[]} props.chains The chains HupApps is deployed on, as the page filters them.
 * @param {(chainId: number, address: string) => bigint|undefined} props.balanceOf
 * @param {(chainId: number, address: string, symbol: string) => React.ReactNode} props.renderBalance
 * @param {(chain: object) => void} props.onWithdrawn Reads that chain's balances again.
 */
export default function AppsSection({ chains, balanceOf, renderBalance, onWithdrawn }) {
  const { address } = useConnection()
  const { mutateAsync: writeContractAsync } = useWriteContract()
  const [receiver, setReceiver] = useState('')
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null)

  const to = receiver.trim() || address

  const withdraw = async (chain, contract) => {
    setBusy(chain.id)
    setResult(null)
    try {
      const hash = await writeContractAsync({ address: contract, abi: appsAbi, functionName: 'withdrawAll', args: [to], chainId: chain.id })
      await waitForTransactionReceipt(config, { hash, chainId: chain.id })
      setResult({ ok: true, text: `Everything on ${chain.name} was sent to ${to}.` })
      onWithdrawn(chain)
    } catch (error) {
      setResult({ ok: false, text: describeWalletError(error) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <RoleEditor role={APP_REVIEWER} />

      <section className={styles['admin-contracts__section']}>
        <header className={styles['admin-contracts__header']}>
          <h2 className={styles['admin-contracts__title']}>HupApps contract (retired)</h2>
          <p className={styles['admin-contracts__subtitle']}>
            Listing an app is free now. The admin wallet can still take out what the contract collected.
          </p>
        </header>

        <div className={styles['admin-contracts__card']}>
          <div className={styles['admin-contracts__input-group']}>
            <label className={styles['admin-contracts__detail-label']} htmlFor="apps-receiver">
              Send it to
            </label>
            <input
              id="apps-receiver"
              type="text"
              className={styles['admin-contracts__input']}
              value={receiver}
              onChange={(event) => setReceiver(event.target.value)}
              placeholder={address ?? '0x…'}
              spellCheck={false}
              disabled={busy !== null}
            />
          </div>

          {chains.length === 0 ? (
            <p className={styles['admin-contracts__empty']}>No HupApps deployments match this filter.</p>
          ) : (
            <ul className={styles['admin-contracts__list']}>
              {chains.map((chain) => {
                const contract = CONTRACTS[`chain${chain.id}`].apps
                const explorer = chain.blockExplorers?.default?.url?.replace(/\/$/, '')

                return (
                  <li key={chain.id} className={clsx(styles['admin-contracts__list-row'], styles['admin-contracts__list-row--wraps'])}>
                    <span>
                      <strong>{chain.name}</strong>
                      <br />
                      {explorer ? (
                        <a href={`${explorer}/address/${contract}`} target="_blank" rel="noopener noreferrer">
                          <code>{contract}</code> ↗
                        </a>
                      ) : (
                        <code>{contract}</code>
                      )}
                    </span>
                    {renderBalance(chain.id, contract, chain.nativeCurrency.symbol)}
                    <button
                      type="button"
                      className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                      onClick={() => withdraw(chain, contract)}
                      // The contract refuses to send nothing
                      disabled={!isAddress(to ?? '') || busy !== null || balanceOf(chain.id, contract) === 0n}
                    >
                      {busy === chain.id ? 'Withdrawing…' : 'Withdraw all'}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {result && (
            <div className={clsx(styles['admin-contracts__validation'], result.ok ? styles['admin-contracts__validation--success'] : styles['admin-contracts__validation--error'])}>
              {result.text}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
