'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { getAddress, isAddress } from 'viem'
import { useConfig, useConnection, useReadContracts } from 'wagmi'
import { getConnection, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import { ChatCircleIcon, FireIcon, PaperPlaneTiltIcon, QrCodeIcon, ScanIcon, ShieldCheckIcon, TicketIcon, UserMinusIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { DROP_STANDARDS, baseStandardOf, isV2Standard } from '@/lib/drops'
import { collectionAbi, isNumberedBase, tokenIdArg } from '@/lib/tokenize/collection'
import { describeWalletError } from '@/lib/walletErrors'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useChatDockStore } from '@/stores/useChatDockStore'
import TicketDialog from './TicketDialog'
import CheckInScanner from './CheckInScanner'
import styles from './TokenizeTools.module.scss'

const AIRDROP_BATCH = 200
const AIRDROP_NUMBERED_TOKENS = 500
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`

/** "0xabc…, 2" per line (quantity optional, default 1), merged per address. */
const parseRecipients = (text) => {
  const totals = new Map()
  const bad = []
  for (const line of String(text).split(/\r?\n/)) {
    const [rawAddress, rawQuantity] = line.split(/[,\s;]+/).filter(Boolean)
    if (!rawAddress) continue
    const quantity = rawQuantity === undefined ? 1 : Number(rawQuantity)
    if (!isAddress(rawAddress) || !Number.isInteger(quantity) || quantity < 1) {
      bad.push(line.trim())
      continue
    }
    const address = getAddress(rawAddress)
    totals.set(address, (totals.get(address) ?? 0) + quantity)
  }
  return { recipients: [...totals.entries()].map(([address, quantity]) => ({ address, quantity })), bad }
}

/** Splits recipients into contract-sized batches: 200 wallets, and 500 tokens on a numbered collection. */
const batchesOf = (recipients, numbered) => {
  const batches = []
  let current = []
  let tokens = 0
  for (const recipient of recipients) {
    if (current.length === AIRDROP_BATCH || (numbered && tokens + recipient.quantity > AIRDROP_NUMBERED_TOKENS)) {
      batches.push(current)
      current = []
      tokens = 0
    }
    current.push(recipient)
    tokens += recipient.quantity
  }
  if (current.length) batches.push(current)
  return batches
}

/**
 * Tokenize's tools on a drop page. Everyone sees the launch terms; a holder can show a ticket and
 * redeem; the collection's owner can airdrop, revoke (when launched revocable), check guests in and
 * work through redemptions. Terms and owner are read from the collection itself, never assumed.
 *
 * `actions` is the template's own list (config/tokenize.js): tickets and check-in only show when
 * it includes 'checkin'. null means a drop made outside Tokenize, which gets every tool.
 */
export default function TokenizeTools({ chainId, dropId, drop, collection, actions = null }) {
  const config = useConfig()
  const { address } = useConnection()
  const session = useStocksSession('tokenize')
  const openDm = useChatDockStore((state) => state.openDm)
  const ticketRef = useRef(null)

  const standardId = Number(drop?.standardId ?? 0)
  const v2 = isV2Standard(standardId)
  const numbered = isNumberedBase(standardId)
  const base = baseStandardOf(standardId)
  const abi = useMemo(() => collectionAbi(standardId), [standardId])

  const balanceArgs = base === DROP_STANDARDS.ERC1155 ? [address, 0n] : [address]
  const { data: reads, refetch } = useReadContracts({
    allowFailure: true,
    contracts: collection
      ? [
          { address: collection, abi, functionName: 'burnable', chainId },
          { address: collection, abi, functionName: 'transferable', chainId },
          { address: collection, abi, functionName: 'revocable', chainId },
          { address: collection, abi, functionName: 'owner', chainId },
          ...(address ? [{ address: collection, abi, functionName: 'balanceOf', args: balanceArgs, chainId }] : []),
          ...(address && base === DROP_STANDARDS.LSP8 ? [{ address: collection, abi, functionName: 'tokenIdsOf', args: [address], chainId }] : []),
        ]
      : [],
    query: { enabled: Boolean(collection) },
  })
  const value = (index) => (reads?.[index]?.status === 'success' ? reads[index].result : undefined)
  const burnable = value(0) === true
  const transferable = v2 ? value(1) !== false : true
  const revocable = v2 && value(2) === true
  const owner = value(3)
  const balance = address ? Number(value(4) ?? 0) : 0
  const lsp8Ids = (value(5) ?? []).map((id) => BigInt(id).toString())
  const isOwner = Boolean(address && owner && getAddress(owner) === getAddress(address))

  const [tokenId, setTokenId] = useState('')
  const chosenTokenId = tokenId || lsp8Ids[0] || ''
  const [busy, setBusy] = useState(null)

  const send = useCallback(
    async (functionName, args) => {
      if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId })
      const hash = await writeContract(config, { account: address, address: collection, abi, functionName, args, chainId })
      const receipt = await waitForTransactionReceipt(config, { hash, chainId })
      if (receipt.status !== 'success') throw new Error('The transaction reverted')
      return hash
    },
    [config, chainId, address, collection, abi],
  )

  const withSession = useCallback(async () => session.session || (await session.signIn().catch(() => null)), [session])

  // --- holder: redeem ---
  const [redeemCount, setRedeemCount] = useState('1')
  const redeem = async () => {
    setBusy('redeem')
    try {
      const args =
        base === DROP_STANDARDS.ERC721
          ? [BigInt(chosenTokenId)]
          : base === DROP_STANDARDS.LSP8
            ? [tokenIdArg(standardId, chosenTokenId), '0x']
            : base === DROP_STANDARDS.ERC1155
              ? [address, 0n, BigInt(redeemCount)]
              : [address, BigInt(redeemCount), '0x']
      const hash = await send('burn', args)
      const token = await withSession()
      if (token) {
        const result = await stocksRequest('/api/v1/tokenize/redemptions', token, { method: 'POST', body: JSON.stringify({ chainId, dropId: String(dropId), txHash: hash }) })
        toast('Redeemed. Send the creator your details in a private message.', 'success')
        if (result?.creator) openDm(result.creator)
      } else {
        toast('Redeemed onchain. Sign in to let the creator know.', 'success')
      }
      refetch()
    } catch (error) {
      toast(describeWalletError(error, { fallback: error.message || 'Could not redeem' }), 'error')
    } finally {
      setBusy(null)
    }
  }

  // --- creator: airdrop ---
  const [airdropText, setAirdropText] = useState('')
  const parsed = useMemo(() => parseRecipients(airdropText), [airdropText])
  const [airdropProgress, setAirdropProgress] = useState(null)
  const airdrop = async () => {
    const batches = batchesOf(parsed.recipients, numbered)
    setBusy('airdrop')
    try {
      for (let index = 0; index < batches.length; index += 1) {
        setAirdropProgress(`Batch ${index + 1} of ${batches.length}`)
        const batch = batches[index]
        await send('creatorMint', [batch.map((item) => item.address), batch.map((item) => BigInt(item.quantity))])
      }
      toast(`Sent to ${parsed.recipients.length} wallet${parsed.recipients.length === 1 ? '' : 's'}`, 'success')
      setAirdropText('')
      refetch()
    } catch (error) {
      toast(describeWalletError(error, { fallback: 'The airdrop failed', known: { SupplyExceeded: 'That is more than the supply left', InvalidBatch: 'Check the addresses and amounts' } }), 'error')
    } finally {
      setBusy(null)
      setAirdropProgress(null)
    }
  }

  // --- creator: revoke ---
  const [revokeTarget, setRevokeTarget] = useState('')
  const [revokeAmount, setRevokeAmount] = useState('1')
  const revoke = async () => {
    setBusy('revoke')
    try {
      const args = numbered ? [tokenIdArg(standardId, revokeTarget)] : [getAddress(revokeTarget), BigInt(revokeAmount)]
      await send('revoke', args)
      toast('Taken back', 'success')
      setRevokeTarget('')
      refetch()
    } catch (error) {
      toast(describeWalletError(error, { fallback: 'Could not take it back' }), 'error')
    } finally {
      setBusy(null)
    }
  }

  // --- creator: redemptions ---
  const [redemptions, setRedemptions] = useState(null)
  const loadRedemptions = useCallback(async () => {
    if (!session.session) return
    try {
      const data = await session.request(`/api/v1/tokenize/redemptions?chainId=${chainId}&dropId=${dropId}`)
      setRedemptions(data.redemptions)
    } catch {
      setRedemptions([])
    }
  }, [session, chainId, dropId])
  useEffect(() => {
    // loadRedemptions sets state only after its request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isOwner && burnable) loadRedemptions()
  }, [isOwner, burnable, loadRedemptions])

  const fulfil = async (id) => {
    try {
      await session.request('/api/v1/tokenize/redemptions', { method: 'PATCH', body: JSON.stringify({ chainId, dropId: String(dropId), id }) })
      loadRedemptions()
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  if (!collection || !drop) return null
  const holds = balance > 0
  const checkIn = actions === null || actions.includes('checkin')
  if (!v2 && !holds && !isOwner) return null

  const parsedValid = parsed.recipients.length > 0 && parsed.bad.length === 0
  const revokeValid = numbered ? /^\d+$/.test(revokeTarget) : isAddress(revokeTarget) && Number(revokeAmount) >= 1

  return (
    <section className={styles.tools} aria-labelledby="tokenize-tools-title">
      <h2 id="tokenize-tools-title" className={styles.tools__title}>
        <TicketIcon size={18} aria-hidden="true" /> Using this token
      </h2>

      {v2 && (
        <ul className={styles.terms} aria-label="Launch terms">
          <li className={clsx(transferable && styles['terms__on'])}>{transferable ? 'Can be sent and resold' : 'Stays with its holder'}</li>
          <li className={clsx(burnable && styles['terms__on'])}>{burnable ? 'Can be redeemed' : 'Cannot be burned'}</li>
          <li className={clsx(revocable && styles['terms__warn'])}>
            <ShieldCheckIcon size={13} aria-hidden="true" /> {revocable ? 'The creator can take it back' : 'Nobody can take it away'}
          </li>
        </ul>
      )}

      {holds && (
        <div className={styles.tools__block}>
          <h3>You hold {balance}</h3>
          {numbered && (
            <label className={styles.tools__field}>
              <span>Token</span>
              {lsp8Ids.length ? (
                <select className={styles.tools__input} value={chosenTokenId} onChange={(event) => setTokenId(event.target.value)}>
                  {lsp8Ids.map((id) => (
                    <option key={id} value={id}>
                      #{id}
                    </option>
                  ))}
                </select>
              ) : (
                <input className={styles.tools__input} inputMode="numeric" value={tokenId} onChange={(event) => setTokenId(event.target.value.replace(/\D/g, ''))} placeholder="Your token number" />
              )}
            </label>
          )}
          <div className={styles.tools__row}>
            {checkIn && (
              <button type="button" className={styles.tools__button} onClick={() => ticketRef.current?.open()} disabled={numbered && !chosenTokenId}>
                <QrCodeIcon size={15} aria-hidden="true" /> Show ticket
              </button>
            )}
            {burnable && (
              <>
                {!numbered && (
                  <input className={clsx(styles.tools__input, styles['tools__input--small'])} inputMode="numeric" value={redeemCount} onChange={(event) => setRedeemCount(event.target.value.replace(/\D/g, ''))} aria-label="How many to redeem" />
                )}
                <button
                  type="button"
                  className={styles.tools__button}
                  onClick={redeem}
                  disabled={busy !== null || (numbered ? !chosenTokenId : !(Number(redeemCount) >= 1 && Number(redeemCount) <= balance))}
                >
                  {busy === 'redeem' ? <Spinner size={14} label="Redeeming" /> : <FireIcon size={15} aria-hidden="true" />} Redeem
                </button>
              </>
            )}
          </div>
          {burnable && <p className={styles.tools__fine}>Redeeming burns the token for good. Afterwards you message the creator your details privately.</p>}
          <TicketDialog ref={ticketRef} chainId={chainId} dropId={String(dropId)} holder={address} tokenId={numbered ? chosenTokenId : ''} label={drop?.name || 'Your ticket'} />
        </div>
      )}

      {isOwner && v2 && (
        <>
          <div className={styles.tools__block}>
            <h3>
              <PaperPlaneTiltIcon size={16} aria-hidden="true" /> Send to wallets
            </h3>
            <textarea
              className={styles.tools__input}
              rows={4}
              value={airdropText}
              onChange={(event) => setAirdropText(event.target.value)}
              placeholder={'One wallet per line, with an optional amount:\n0x1234…abcd, 2\n0x5678…ef01'}
              aria-label="Wallets to send to"
            />
            {parsed.bad.length > 0 && <p className={styles.tools__error}>Not valid: {parsed.bad.slice(0, 3).join(' · ')}</p>}
            <div className={styles.tools__row}>
              <button type="button" className={styles.tools__primary} onClick={airdrop} disabled={busy !== null || !parsedValid}>
                {busy === 'airdrop' ? <Spinner size={14} label="Sending" /> : null}
                {busy === 'airdrop' ? airdropProgress : `Send to ${parsed.recipients.length || ''} wallet${parsed.recipients.length === 1 ? '' : 's'}`}
              </button>
              <span className={styles.tools__fine}>Free: you pay gas only. Up to 200 wallets per transaction.</span>
            </div>
          </div>

          {revocable && (
            <div className={styles.tools__block}>
              <h3>
                <UserMinusIcon size={16} aria-hidden="true" /> Take back
              </h3>
              <div className={styles.tools__row}>
                <input
                  className={styles.tools__input}
                  value={revokeTarget}
                  onChange={(event) => setRevokeTarget(numbered ? event.target.value.replace(/\D/g, '') : event.target.value.trim())}
                  placeholder={numbered ? 'Token number' : 'Holder wallet 0x…'}
                  aria-label={numbered ? 'Token number to take back' : 'Holder to take tokens back from'}
                />
                {!numbered && (
                  <input className={clsx(styles.tools__input, styles['tools__input--small'])} inputMode="numeric" value={revokeAmount} onChange={(event) => setRevokeAmount(event.target.value.replace(/\D/g, ''))} aria-label="How many" />
                )}
                <button type="button" className={styles.tools__button} onClick={revoke} disabled={busy !== null || !revokeValid}>
                  {busy === 'revoke' ? <Spinner size={14} label="Taking back" /> : null} Take back
                </button>
              </div>
              <p className={styles.tools__fine}>Spend points, end a membership or cancel a certificate. Holders were told you can.</p>
            </div>
          )}
        </>
      )}

      {isOwner && checkIn && (
        <div className={styles.tools__block}>
          <h3>
            <ScanIcon size={16} aria-hidden="true" /> Check guests in
          </h3>
          {session.session ? (
            <CheckInScanner request={session.request} />
          ) : (
            <button type="button" className={styles.tools__button} onClick={() => session.signIn()} disabled={session.signingIn}>
              Sign in to scan tickets
            </button>
          )}
        </div>
      )}

      {isOwner && burnable && (
        <div className={styles.tools__block}>
          <h3>
            <FireIcon size={16} aria-hidden="true" /> Redemptions
          </h3>
          {!session.session && (
            <button type="button" className={styles.tools__button} onClick={() => session.signIn()} disabled={session.signingIn}>
              Sign in to see redemptions
            </button>
          )}
          {session.session && redemptions?.length === 0 && <p className={styles.tools__fine}>Nobody has redeemed yet.</p>}
          {redemptions?.length > 0 && (
            <ul className={styles.redemptions}>
              {redemptions.map((item) => (
                <li key={item.id}>
                  <span>
                    <strong>{short(item.holder)}</strong> redeemed {item.redeemed.endsWith('x') ? item.redeemed.slice(0, -1) : `#${item.redeemed.split(',').join(', #')}`}
                  </span>
                  <span className={styles.redemptions__actions}>
                    <button type="button" className={styles.tools__button} onClick={() => openDm(item.holder)}>
                      <ChatCircleIcon size={14} aria-hidden="true" /> Message
                    </button>
                    {item.status === 'pending' ? (
                      <button type="button" className={styles.tools__primary} onClick={() => fulfil(item.id)}>
                        Mark done
                      </button>
                    ) : (
                      <span className={styles.redemptions__done}>Done</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
