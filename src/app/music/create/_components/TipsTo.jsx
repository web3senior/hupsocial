'use client'

import { MicrophoneStageIcon, WalletIcon } from '@phosphor-icons/react'
import Image from 'next/image'
import RecipientField from '@/components/ui/RecipientField'
import WalletKind from '@/components/WalletKind'
import { appChains } from '@/config/contracts'
import { useWalletKind } from '@/hooks/useWalletKind'
import { shortAddress } from '@/lib/address'
import UPlogo from '@/../public/up.png'
import styles from './TipsTo.module.scss'

const listOf = new Intl.ListFormat('en')

/** What can reach a wallet of this kind. */
const reach = ({ kind, networks }) => {
  if (kind === 'profile') return 'It exists only on LUKSO, so it gets tips in LYX.'
  if (kind === 'contract') return `It exists only on ${listOf.format(networks.map((id) => appChains.find((chain) => chain.id === id).name))}, so it gets tips only there.`
  return 'It gets tips in every coin they can be given in.'
}

/**
 * Who gets the tips for an artist: its maker, or a wallet they enter for it.
 * @param {Object} props
 * @param {string} props.owner The maker's wallet.
 * @param {'maker' | 'artist'} props.value
 * @param {(value: 'maker' | 'artist') => void} props.onChange
 * @param {{ input: string, address: string | null, profile: Object | null }} props.wallet The one entered for it.
 * @param {(wallet: Object) => void} props.onWallet
 * @param {string} [props.error] What is wrong with that.
 */
export default function TipsTo({ owner, value, onChange, wallet, onWallet, error }) {
  const isProfile = useWalletKind(owner)?.kind === 'profile'
  const entered = useWalletKind(wallet.address)
  // While something unfinished stands there, the field itself says what is wrong with it
  const isUnfinished = Boolean(wallet.input.trim() && !wallet.address)
  const problem = entered?.kind === 'token' ? 'That is the address of a coin, not of a wallet.' : !isUnfinished && error
  const choices = [
    {
      id: 'maker',
      sign: isProfile ? <Image src={UPlogo} alt="" width={22} height={22} /> : <WalletIcon size={22} aria-hidden="true" />,
      title: isProfile ? 'My Universal Profile' : 'My wallet',
      text: isProfile ? `${shortAddress(owner)}, in LYX only` : shortAddress(owner),
    },
    {
      id: 'artist',
      sign: <MicrophoneStageIcon size={22} aria-hidden="true" />,
      title: 'A wallet for the artist',
      text: wallet.address ? shortAddress(wallet.address) : 'Enter its address',
    },
  ]
  return (
    <fieldset className={styles.tips}>
      <legend>Tips go to</legend>
      <div className={styles.tips__choices}>
        {choices.map(({ id, sign, title, text }) => (
          <label key={id} className={styles.tips__one}>
            <input type="radio" name="tipsTo" value={id} checked={id === value} onChange={() => onChange(id)} />
            {sign}
            <span>
              <strong>{title}</strong>
              <span>{text}</span>
            </span>
          </label>
        ))}
      </div>
      {value === 'artist' && (
        <div className={styles.tips__wallet}>
          {/* Above the field, because its suggestions open over what is under it */}
          {problem && (
            <p className={styles.tips__error} role="alert">
              {problem}
            </p>
          )}
          <RecipientField name="wallet" label="The artist’s wallet" placeholder="0x address, name or ENS" value={wallet} onChange={onWallet} viewer={owner} exclude={[owner]} />
          {entered && entered.kind !== 'token' && (
            <p>
              <WalletKind kind={entered.kind} /> · {reach(entered)}
            </p>
          )}
          <p>Use a wallet that you hold the keys of, not a deposit address of an exchange. What goes to a wrong address is lost.</p>
        </div>
      )}
    </fieldset>
  )
}
