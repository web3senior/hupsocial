'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useDisconnect } from 'wagmi'
import { XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import UsernameField from '@/components/UsernameField'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useClientMounted } from '@/hooks/useClientMount'
import { useProfile } from '@/hooks/useProfile'
import { isEvmAddress } from '@/lib/address'
import { isFramedByGridHost } from '@/lib/upProviderClient'
import { suggestUsername } from '@/lib/username'
import { readFirstConnect, clearFirstConnect } from '@/lib/firstConnect'
import styles from './UsernameGate.module.scss'

/* How long "Later" holds for an account that already existed before handles did. Long enough not
   to nag, short enough that the namespace fills. A wallet's first ever connect is not offered it. */
const SNOOZE_MS = 24 * 60 * 60 * 1000
const snoozeKey = (address) => `hup:username-later:${address.toLowerCase()}`

const isSnoozed = (address) => {
  try {
    return Number(window.localStorage.getItem(snoozeKey(address)) || 0) > Date.now()
  } catch {
    /* Private windows and blocked storage both land here: ask again rather than never. */
    return false
  }
}

const snooze = (address) => {
  try {
    window.localStorage.setItem(snoozeKey(address), String(Date.now() + SNOOZE_MS))
  } catch {
    /* Nothing to remember it with — the modal simply opens again next time. */
  }
}

/**
 * Username Gate
 * The one place a wallet is asked for a handle. On a first connect it is part of arriving and the
 * dialog does not offer a way past it; for the accounts that predate handles it is an ask, with
 * Later remembered for a day.
 *
 * EVM only: the claim is proven by an EVM signature, so a Solana session has nothing to sign with.
 */
export default function UsernameGate() {
  const { address, isConnected, kind } = useActiveWallet()
  const mounted = useClientMounted()
  const eligible = mounted && isConnected && kind === 'evm' && isEvmAddress(address) && !isFramedByGridHost()
  const { profile, isLoading, mutate } = useProfile(eligible ? address : null)

  useEffect(() => {
    if (eligible && profile?.username) clearFirstConnect(address)
  }, [eligible, address, profile?.username])

  // A failed profile read cannot tell us whether a username is missing.
  if (!eligible || isLoading || !profile || profile.unresolved || profile.username) return null
  return <UsernamePrompt key={address} address={address} profile={profile} mutate={mutate} />
}

function UsernamePrompt({ address, profile, mutate }) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const { disconnect } = useDisconnect()
  const [isRequired] = useState(() => readFirstConnect(address))
  const [isOpen, setIsOpen] = useState(() => isRequired || !isSnoozed(address))
  const [chooseOwn, setChooseOwn] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (isOpen) dialog.open()
    else dialog.close()
  }, [isOpen])

  const handleClaimed = useCallback(() => {
    clearFirstConnect(address)
    setIsOpen(false)
    mutate?.()
  }, [address, mutate])

  const handleLater = useCallback(() => {
    if (address) snooze(address)
    setIsOpen(false)
  }, [address])

  const handleDisconnect = useCallback(() => {
    clearFirstConnect(address)
    setIsOpen(false)
    disconnect()
  }, [address, disconnect])

  const suggestion = chooseOwn ? '' : suggestUsername(profile?.name)

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.gate}
      aria-labelledby={titleId}
      closedBy={isRequired ? 'none' : 'closerequest'}
      /* Esc and the backdrop are both ways past a required prompt, so a required one takes neither */
      onCancel={(event) => {
        event.stopPropagation()
        event.preventDefault()
        if (!isRequired) handleLater()
      }}
      onClose={(event) => {
        event.stopPropagation()
        setIsOpen(false)
      }}
    >
      {!isRequired && (
        <button type="button" className={styles.gate__close} aria-label="Remind me later" onClick={handleLater}>
          <XIcon size={19} weight="bold" aria-hidden="true" />
        </button>
      )}
      <div className={styles.gate__coin} aria-hidden="true" />
      <h1 className={styles.gate__title} id={titleId}>
        {suggestion ? <>Ready to claim<br />your username?</> : 'Choose your username'}
      </h1>
      <p className={styles.gate__note}>Sign with your wallet. No gas fees.</p>

      <UsernameField
        key={`${address}:${suggestion}`}
        address={address}
        suggestion={suggestion}
        inDialog
        enabled={isOpen}
        autoFocus
        label=""
        onClaimed={handleClaimed}
        onChooseOwn={suggestion ? () => setChooseOwn(true) : undefined}
      />
      {(isRequired || !suggestion) && (
        <button type="button" className={styles.gate__quiet} onClick={isRequired ? handleDisconnect : handleLater}>
          {isRequired ? 'Disconnect' : 'Maybe later'}
        </button>
      )}
    </NativeDialog>
  )
}
