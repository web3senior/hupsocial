'use client'

/**
 * @file components/chat/DmUnlock.jsx
 * @description The screen in front of private messages while this browser does not hold them open.
 * It says which of three things is about to happen, since the button is the same and the question
 * behind it is not: messages are set up for the first time, opened with the password chosen on
 * another device, or opened again here.
 */

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { useChainId, useConnection, useSignMessage } from 'wagmi'
import { ChatCircleDotsIcon, LockKeyIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { profileDisplayName, useProfile } from '@/hooks/useProfile'
import { sameAddress } from '@/lib/address'
import { fetchDmKey } from '@/lib/dm/dmApi'
import { unlockDmKey } from '@/lib/dm/dmIdentity'
import { EMAIL_CONNECTOR_ID, openEmailLogin, restoreEmbeddedAccount } from '@/lib/embeddedWallet/connector'
import { hasDeviceCheck } from '@/lib/keyVaultV2'
import { describeWalletError, isUnauthorizedAccount, isUserRejection } from '@/lib/walletErrors'
import { useChatDockStore } from '@/stores/useChatDockStore'
import ChatGate from './ChatGate'
import { DmForgot } from './DmRecovery'
import styles from './DmPanel.module.scss'

/** The cache key of "has this wallet ever set messages up". */
export const dmSetUpKey = (me) => ['dm-set-up', me]

export default function DmUnlock({ me }) {
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()
  const { connector } = useConnection()
  const isEmailWallet = connector?.id === EMAIL_CONNECTOR_ID
  const forgotRef = useRef(null)

  // Whether this wallet has messages at all. Until that is known the words are held back; a
  // directory that cannot be read is taken as "yes", which is true of most who get this far
  const {
    data: isSetUp,
    isLoading,
    mutate: setIsSetUp,
  } = useSWR(dmSetUpKey(me), async () => Boolean(await fetchDmKey(me)), { revalidateOnFocus: false, shouldRetryOnError: false })
  const isKnownHere = hasDeviceCheck(me)

  // Somebody's Message button led here: say whose conversation is waiting
  const peer = useChatDockStore((state) => state.dmPeer)
  const waiting = peer && !sameAddress(peer, me) ? peer : null
  const { profile } = useProfile(waiting)
  const toWrite = waiting && profile ? ` to write to ${profileDisplayName(profile, waiting)}` : ''

  const [isUnlocking, setIsUnlocking] = useState(false)
  // Why the last try did not open messages
  const [failure, setFailure] = useState(null)

  const unlock = async ({ startOver = false } = {}) => {
    if (isUnlocking) return
    setIsUnlocking(true)
    setFailure(null)
    try {
      // The email wallet holds its key only while its session lasts: an expired one refuses to
      // sign (4100) until it is restored, silently when this browser still has its share
      if (isEmailWallet) await restoreEmbeddedAccount().catch(() => {})
      await unlockDmKey({ address: me, signMessageAsync, chainId, startOver })
      setIsSetUp(true, { revalidate: false })
    } catch (error) {
      if (isEmailWallet && isUnauthorizedAccount(error)) {
        toast('Your email wallet signed out on this browser. Sign in again, then open messages.', 'error')
        try {
          openEmailLogin()
        } catch {
          // No sign-in surface mounted: the toast says what to do
        }
      } else if (error?.code === 'PASSWORD_FORGOTTEN') {
        forgotRef.current?.open()
      } else if (!isUserRejection(error)) {
        setFailure(describeWalletError(error, { fallback: 'Your messages could not be opened. Try again.' }))
      }
    } finally {
      setIsUnlocking(false)
    }
  }

  const isFirstTime = isSetUp === false
  // Agents and the in-app wallet share the password, so there may be one before there are messages
  const hasPassword = !isFirstTime || isKnownHere
  const words = isFirstTime
    ? {
        icon: ChatCircleDotsIcon,
        title: 'Set up private messages',
        text: `Only you and the person you write to can read them. ${
          isKnownHere ? 'Enter the password you already have for agents or the in-app wallet' : 'Choose a password'
        }${toWrite}. They then stay open on this browser.`,
        label: 'Set up messages',
        note: null,
      }
    : {
        icon: LockKeyIcon,
        title: 'Your messages are locked',
        text: `Enter ${isKnownHere ? 'your password once' : 'the password you chose when you set them up'}${toWrite}. They stay open on this browser until you lock them.`,
        label: 'Unlock messages',
        note: 'Until then you won’t be notified of new ones.',
      }

  return (
    <div className={styles.panel}>
      <ChatGate
        sealed
        pending={isLoading}
        icon={words.icon}
        title={words.title}
        note={words.note}
        error={failure}
        action={{ label: isUnlocking ? 'Opening…' : words.label, onClick: () => unlock(), disabled: isUnlocking }}
        aside={hasPassword ? { label: 'Forgot your password?', onClick: () => forgotRef.current?.open(), disabled: isUnlocking } : null}
      >
        {words.text}
      </ChatGate>

      <DmForgot ref={forgotRef} me={me} hasMessages={!isFirstTime} onStartOver={() => unlock({ startOver: true })} />
    </div>
  )
}
