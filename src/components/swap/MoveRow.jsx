'use client'

import useSWR from 'swr'
import { useConfig } from 'wagmi'
import { readContract } from 'wagmi/actions'
import { ArrowUpRightIcon, XIcon } from '@phosphor-icons/react'
import StatusBadge from '@/components/ui/StatusBadge'
import { ETHEREUM_CHAIN_ID } from '@/config/swap'
import { arrivedCall, messageUrl } from '@/lib/hyperlane'
import { removeMove } from '@/lib/swapMoves'
import { formatAmount } from '@/lib/uniswap'
import { sameAddress } from '@/lib/address'
import styles from './SwapPanel.module.scss'

const POLL_MS = 15_000

/**
 * One amount of LYX on its way to the other network, followed until it arrives.
 * @param {Object} props
 * @param {{messageId: string, toChainId: number, amount: string, recipient: string}} props.move
 * @param {string|null} props.account
 * @param {() => void} props.onArrived
 */
export default function MoveRow({ move, account, onArrived }) {
  const config = useConfig()
  const { data: arrived } = useSWR(['swap-move', move.messageId], () => readContract(config, arrivedCall(move.toChainId, move.messageId)), {
    refreshInterval: (value) => (value ? 0 : POLL_MS),
    onSuccess: (value) => value && onArrived(),
  })
  const toEthereum = move.toChainId === ETHEREUM_CHAIN_ID
  const network = toEthereum ? 'Ethereum' : 'LUKSO'
  const short = `${move.recipient.slice(0, 6)}…${move.recipient.slice(-4)}`

  const note = () => {
    if (!arrived) return `Usually a few minutes. You can close this page${toEthereum ? ' and come back for the last step' : ''}.`
    if (!toEthereum) return `It is in ${sameAddress(account, move.recipient) ? 'your wallet' : short}.`
    return sameAddress(account, move.recipient) ? 'One step left: swap it to ETH below.' : `One step left: connect ${short} and swap it to ETH.`
  }

  return (
    <li className={styles.swap__move}>
      <div className={styles.swap__moveHead}>
        <strong>
          {formatAmount(BigInt(move.amount), 18, 4)} LYX to {network}
        </strong>
        <StatusBadge tone={arrived ? 'approved' : 'progress'}>{arrived ? 'Arrived' : 'On its way'}</StatusBadge>
        <button type="button" className={styles.swap__moveRemove} onClick={() => removeMove(move.messageId)} aria-label="Remove from this list">
          <XIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <p className={styles.swap__moveNote}>
        {note()}{' '}
        <a href={messageUrl(move.messageId)} target="_blank" rel="noopener noreferrer">
          Follow it on Hyperlane <ArrowUpRightIcon size={12} aria-hidden="true" />
        </a>
      </p>
    </li>
  )
}
