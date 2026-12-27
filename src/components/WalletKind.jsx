import Image from 'next/image'
import clsx from 'clsx'
import { WalletIcon } from '@phosphor-icons/react'
import UPlogo from '@/../public/up.png'
import styles from './WalletKind.module.scss'

const NAMES = { profile: 'Universal Profile', wallet: 'Wallet', contract: 'Smart wallet' }

/**
 * Says in what kind of account money lands, with its sign.
 * @param {Object} props
 * @param {'wallet'|'profile'|'contract'|'token'} [props.kind] As hooks/useWalletKind.js gives it. Nothing shows
 *   without it, or for a coin.
 * @param {string} [props.className]
 */
export default function WalletKind({ kind, className }) {
  if (!NAMES[kind]) return null
  return (
    <span className={clsx(styles.kind, className)}>
      {kind === 'profile' ? <Image src={UPlogo} alt="" width={14} height={14} /> : <WalletIcon size={14} aria-hidden="true" />}
      <span>{NAMES[kind]}</span>
    </span>
  )
}
