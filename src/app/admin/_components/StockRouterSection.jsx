'use client'

import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { useConnection, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { createPublicClient, getAddress, isAddress, isAddressEqual } from 'viem'
import { browserTransport, config } from '@/config/wagmi'
import { STOCK_ISSUERS } from '@/config/stocks'
import routerAbi from '@/abis/HupStockRouter.json'
import styles from '../page.module.scss'

// The contract refuses more than this (MAX_FEE_BPS): 1%
const MAX_FEE_BPS = 100

/**
 * Stocks: Hup's trading fee and who receives it, per chain, set in that chain's HupStockRouter.
 * This is the one place the fee changes: the app reads it from the routers (lib/stocks/fees.js),
 * direct trades pay it onchain and KyberSwap trades are charged the same rate to the same wallet.
 * setFee checks msg.sender against the router's owner, so sign from that wallet.
 */
export default function StockRouterSection() {
  const { address } = useConnection()
  const [readings, setReadings] = useState({})
  const [drafts, setDrafts] = useState({})
  const [txStates, setTxStates] = useState({})
  const { mutateAsync: writeContractAsync } = useWriteContract()

  const issuers = Object.values(STOCK_ISSUERS).filter((issuer) => issuer.router?.address)

  const read = useCallback(async (issuer) => {
    const chain = config.chains.find((item) => item.id === issuer.chainId)
    setReadings((prev) => ({ ...prev, [issuer.chainId]: { ...prev[issuer.chainId], loading: true, error: null } }))
    try {
      const client = createPublicClient({ chain, transport: browserTransport(issuer.chainId) })
      const router = getAddress(issuer.router.address)
      const call = (functionName, args = []) => client.readContract({ address: router, abi: routerAbi, functionName, args })
      const [owner, bps, recipient, cashIsFeeToken] = await Promise.all([
        call('owner'),
        call('feeBps'),
        call('feeRecipient'),
        call('isFeeToken', [issuer.cash.address]),
      ])
      const reading = { loading: false, owner, bps: Number(bps), recipient, cashIsFeeToken }
      setReadings((prev) => ({ ...prev, [issuer.chainId]: reading }))
      // The form starts from what is set, so changing only one of the two is one edit
      setDrafts((prev) => ({ ...prev, [issuer.chainId]: prev[issuer.chainId] ?? { percent: String(reading.bps / 100), recipient } }))
    } catch (err) {
      setReadings((prev) => ({ ...prev, [issuer.chainId]: { loading: false, error: err.shortMessage || err.message || 'Read failed' } }))
    }
  }, [])

  useEffect(() => {
    Object.values(STOCK_ISSUERS)
      .filter((issuer) => issuer.router?.address)
      .forEach(read)
  }, [read])

  const save = async (issuer) => {
    const draft = drafts[issuer.chainId]
    const bps = Math.round(Number(draft.percent) * 100)
    setTxStates((prev) => ({ ...prev, [issuer.chainId]: { loading: true } }))
    try {
      const hash = await writeContractAsync({
        address: getAddress(issuer.router.address),
        abi: routerAbi,
        functionName: 'setFee',
        args: [bps, getAddress(draft.recipient)],
        chainId: issuer.chainId,
      })
      await waitForTransactionReceipt(config, { chainId: issuer.chainId, hash })
      setTxStates((prev) => ({ ...prev, [issuer.chainId]: { hash } }))
      // Quotes read the fee through a two-minute cache; ask the server to read it again now
      await fetch('/api/v1/stocks/fees?fresh=1').catch(() => {})
      read(issuer)
    } catch (err) {
      setTxStates((prev) => ({ ...prev, [issuer.chainId]: { error: err.shortMessage || err.message || 'Transaction failed' } }))
    }
  }

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Stocks</h2>
        <p className={styles['admin-contracts__subtitle']}>
          Hup&apos;s fee on stock trades and the wallet it goes to, set in each chain&apos;s HupStockRouter. The app reads them from here:
          direct trades pay the fee onchain, and KyberSwap trades are charged the same rate to the same wallet, always in the stablecoin.
          The contract caps the fee at 1%. Changes reach quotes at once from this page, and within two minutes everywhere else. Sign from
          the router&apos;s owner.
        </p>
      </header>

      <div className={styles['admin-contracts__grid']}>
        {issuers.map((issuer) => {
          const chain = config.chains.find((item) => item.id === issuer.chainId)
          const explorerUrl = chain?.blockExplorers?.default?.url?.replace(/\/$/, '')
          const reading = readings[issuer.chainId]
          const draft = drafts[issuer.chainId] ?? { percent: '', recipient: '' }
          const tx = txStates[issuer.chainId] ?? {}
          const bps = Math.round(Number(draft.percent) * 100)
          const percentValid = draft.percent.trim() !== '' && Number.isFinite(Number(draft.percent)) && bps >= 0 && bps <= MAX_FEE_BPS
          const recipientValid = isAddress(draft.recipient.trim())
          const changed =
            reading &&
            !reading.error &&
            (bps !== reading.bps || (recipientValid && !isAddressEqual(draft.recipient.trim(), reading.recipient)))
          const isOwner = Boolean(address && reading?.owner && isAddressEqual(address, reading.owner))
          const link = (value) =>
            explorerUrl ? (
              <a href={`${explorerUrl}/address/${value}`} target="_blank" rel="noopener noreferrer">
                <code>{value}</code> ↗
              </a>
            ) : (
              <code>{value}</code>
            )

          return (
            <div key={issuer.chainId} className={styles['admin-contracts__card']}>
              <div className={styles['admin-contracts__card-header']}>
                <div className={styles['admin-contracts__network-info']}>
                  {chain?.iconUrl && (
                    <div className={styles['admin-contracts__card-icon']}>
                      <img src={chain.iconUrl} alt="" />
                    </div>
                  )}
                  <h3 className={styles['admin-contracts__card-title']}>
                    {issuer.chainName} · {issuer.label}
                  </h3>
                </div>
                <span
                  className={clsx(
                    styles['admin-contracts__badge'],
                    reading && !reading.error && !reading.loading && styles['admin-contracts__badge--override']
                  )}
                >
                  {reading?.loading ? '…' : reading?.error ? 'UNREADABLE' : reading ? `${reading.bps / 100}%` : '…'}
                </span>
              </div>

              <div className={styles['admin-contracts__details']}>
                <div className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>Router</span>
                  <span className={styles['admin-contracts__detail-value']}>{link(getAddress(issuer.router.address))}</span>
                </div>
                {reading && !reading.error && !reading.loading && (
                  <>
                    <div className={styles['admin-contracts__detail-row']}>
                      <span className={styles['admin-contracts__detail-label']}>Fee</span>
                      <span className={styles['admin-contracts__detail-value']}>
                        {reading.bps / 100}% ({reading.bps} bps) in {issuer.cash.symbol}
                        {reading.cashIsFeeToken ? '' : ` — ${issuer.cash.symbol} is not set as a fee token`}
                      </span>
                    </div>
                    <div className={styles['admin-contracts__detail-row']}>
                      <span className={styles['admin-contracts__detail-label']}>Recipient</span>
                      <span className={styles['admin-contracts__detail-value']}>{link(reading.recipient)}</span>
                    </div>
                    <div className={styles['admin-contracts__detail-row']}>
                      <span className={styles['admin-contracts__detail-label']}>Owner</span>
                      <span className={styles['admin-contracts__detail-value']}>
                        {link(reading.owner)}
                        {address && (isOwner ? ' · your wallet' : ' · not your connected wallet')}
                      </span>
                    </div>
                  </>
                )}
                {reading?.error && (
                  <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>
                    {reading.error}
                  </div>
                )}
              </div>

              {reading && !reading.error && !reading.loading && (
                <form
                  className={styles['admin-contracts__edit-form']}
                  onSubmit={(event) => {
                    event.preventDefault()
                    save(issuer)
                  }}
                >
                  <div className={styles['admin-contracts__input-group']}>
                    <label className={styles['admin-contracts__detail-label']} htmlFor={`stock-fee-${issuer.chainId}`}>
                      Fee, % of each trade (0 to 1)
                    </label>
                    <input
                      id={`stock-fee-${issuer.chainId}`}
                      type="text"
                      inputMode="decimal"
                      className={styles['admin-contracts__input']}
                      value={draft.percent}
                      onChange={(event) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [issuer.chainId]: { ...draft, percent: event.target.value.replace(/[^0-9.]/g, '') },
                        }))
                      }
                      placeholder="0.25"
                    />
                  </div>
                  <div className={styles['admin-contracts__input-group']}>
                    <label className={styles['admin-contracts__detail-label']} htmlFor={`stock-recipient-${issuer.chainId}`}>
                      Fee recipient
                    </label>
                    <input
                      id={`stock-recipient-${issuer.chainId}`}
                      type="text"
                      className={styles['admin-contracts__input']}
                      value={draft.recipient}
                      onChange={(event) =>
                        setDrafts((prev) => ({ ...prev, [issuer.chainId]: { ...draft, recipient: event.target.value } }))
                      }
                      placeholder="0x..."
                      spellCheck={false}
                    />
                  </div>

                  {!percentValid && (
                    <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>
                      Enter a fee from 0 to 1%.
                    </div>
                  )}
                  {percentValid && !recipientValid && (
                    <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>
                      Enter the recipient&apos;s address.
                    </div>
                  )}
                  {address && !isOwner && (
                    <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>
                      Connect the router&apos;s owner to change this: the contract refuses anyone else.
                    </div>
                  )}
                  {tx.error && (
                    <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>
                      {tx.error}
                    </div>
                  )}
                  {tx.hash && (
                    <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--success'])}>
                      Updated{' '}
                      {explorerUrl ? (
                        <a href={`${explorerUrl}/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer">
                          {tx.hash.slice(0, 10)}… ↗
                        </a>
                      ) : (
                        <code>{tx.hash.slice(0, 10)}…</code>
                      )}
                    </div>
                  )}

                  <div className={styles['admin-contracts__actions']}>
                    <button
                      type="submit"
                      className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
                      disabled={!percentValid || !recipientValid || !changed || !isOwner || tx.loading}
                    >
                      {tx.loading ? 'Confirming…' : 'Update fee'}
                    </button>
                    <button
                      type="button"
                      className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                      onClick={() => read(issuer)}
                      disabled={reading?.loading}
                    >
                      Refresh
                    </button>
                  </div>
                </form>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
