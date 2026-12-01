'use client'

/**
 * @file GlobeRevealPanel.jsx
 * @description Where one globe stands, driven by HupGlobes.statusOf: not minted yet, rolling
 * (waiting for its block), ready to reveal, or expired. Anyone can reveal, so the button shows
 * for every visitor and nobody waits on a backend; an expired commit can only be rolled again by
 * the globe's owner, for another mint fee. A revealed globe needs no panel at all.
 */

import { useState } from 'react'
import Link from 'next/link'
import { useBlockNumber, useConnection } from 'wagmi'
import { GLOBE_REVEAL_MINUTES, GLOBES_ADDRESS, GLOBES_CHAIN_ID, GLOBES_MINT_PAUSED, revealMinutesLeft } from '@/config/globes'
import { GLOBE_STATUS, GLOBES_ABI } from '@/lib/globeContracts'
import { shortTxError } from '@/lib/utils'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import { formatLyx, sendGlobeTx } from '@/lib/globeTx'
import styles from './GlobeView.module.scss'

/**
 * @param {number} props.number
 * @param {boolean} props.isOwner
 * @param {ReturnType<import('@/hooks/useGlobeChain').useGlobeToken>} props.chain
 * @param {() => void} props.onShowOdds
 */
export default function GlobeRevealPanel({ number, isOwner, chain, onShowOdds }) {
  const { address, chain: walletChain } = useConnection()
  const [busy, setBusy] = useState(null)
  // While the roll waits, count down the minutes left before it expires
  const waiting = chain.status === GLOBE_STATUS.COMMITTED || chain.status === GLOBE_STATUS.REVEALABLE
  const { data: blockNumber } = useBlockNumber({ chainId: GLOBES_CHAIN_ID, watch: waiting, query: { enabled: waiting } })
  const minutesLeft = revealMinutesLeft(chain.commitBlock, blockNumber)
  const deadline = minutesLeft === null
    ? `Reveal within about ${GLOBE_REVEAL_MINUTES} minutes of minting, or the roll expires and rolling again costs another mint.`
    : `About ${minutesLeft < 1 ? 'a minute' : `${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}`} left to reveal. After that the roll expires, and rolling again costs another mint.`

  const send = async (functionName, { args, value, label, done }) => {
    setBusy(label)
    try {
      await sendGlobeTx({ account: address, walletChainId: walletChain?.id, address: GLOBES_ADDRESS, abi: GLOBES_ABI, functionName, args, value })
      toast(done, 'success')
      await chain.refetch()
    } catch (error) {
      toast(shortTxError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const button = (text, onClick, disabled = false) => (
    <button type="button" className={styles.mint__button} onClick={onClick} disabled={disabled || Boolean(busy)}>
      {busy ? (
        <>
          <Spinner size={16} label={busy} /> {busy}
        </>
      ) : (
        text
      )}
    </button>
  )

  if (!chain.configured) {
    return (
      <div className={styles.mint}>
        <p className={styles.mint__text}>
          A preview of globe #{number}. Each globe is rolled from the block after it&apos;s minted, so the real one will look different.{' '}
          <button type="button" className={styles.mint__link} onClick={onShowOdds}>See the odds</button>
        </p>
      </div>
    )
  }

  if (chain.loading || chain.status === undefined) {
    return (
      <div className={styles.mint}>
        <Spinner size={20} label="Checking this globe" />
      </div>
    )
  }

  switch (chain.status) {
    case GLOBE_STATUS.NONE:
      return (
        <div className={styles.mint}>
          <p className={styles.mint__text}>
            Globe #{number} hasn&apos;t been minted yet. <Link href="/globes">Mint one</Link>
          </p>
        </div>
      )
    case GLOBE_STATUS.COMMITTED:
      return (
        <div className={styles.mint}>
          <p className={styles.mint__text}>
            <Spinner size={16} label="Rolling" /> Rolling… waiting for the next block.
          </p>
        </div>
      )
    case GLOBE_STATUS.REVEALABLE:
      return (
        <div className={styles.mint}>
          <p className={styles.mint__text}>The block is in. Reveal the globe to see what it rolled.</p>
          <p className={styles.mint__text} role="alert">{deadline}</p>
          {address
            ? button('Reveal', () => send('reveal', { args: [chain.tokenId], label: 'Revealing…', done: 'Revealed!' }))
            : <p className={styles.mint__text}>Connect a wallet to reveal it.</p>}
        </div>
      )
    case GLOBE_STATUS.EXPIRED:
      return (
        <div className={styles.mint}>
          <p className={styles.mint__text}>
            {isOwner
              ? 'Nobody revealed this roll within 256 blocks, so its block hash is gone. Roll again to finish your globe.'
              : 'This roll expired before anyone revealed it. Its owner can roll again.'}
          </p>
          {isOwner && GLOBES_MINT_PAUSED && (
            <p className={styles.mint__text}>Rolling again opens with the next version of Hup Globes. Your globe is safe until then.</p>
          )}
          {isOwner && !GLOBES_MINT_PAUSED && button(`Roll again for ${formatLyx(chain.mintPrice)}`, () =>
            send('recommit', { args: [chain.tokenId], value: chain.mintPrice, label: 'Rolling…', done: 'Rolled again. Reveal it in a moment.' }), chain.mintPrice === undefined)}
        </div>
      )
    default:
      return null
  }
}
