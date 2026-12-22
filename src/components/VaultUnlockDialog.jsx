'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useConnection, useSignMessage, useSignTypedData } from 'wagmi'
import clsx from 'clsx'
import { EyeIcon, EyeSlashIcon, LockKeyIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { rememberUnlockedBurner } from '@/lib/burnerStorage'
import { toast } from '@/components/NextToast'
import { getBurnerVersion, unlockBurnerFromCachedMasters } from '@/lib/burnerSession'
import { clearMasterSecret, unlockMaster } from '@/lib/securityVault'
import { hasDeviceCheck, rejectMasterV2, unlockMasterV2 } from '@/lib/keyVaultV2'
import { describeWalletError, isUnauthorizedAccount } from '@/lib/walletErrors'
import { setVaultUnlockHandler } from '@/lib/vaultUnlockBus'
import styles from './VaultUnlockDialog.module.scss'

/**
 * The app-wide vault unlock, mounted once in the shell and reached through the same
 * promise-shaped handler bus the embedded wallet's tx confirm uses. Anything that needs the
 * session key — batch like, a sponsored write, a gasless mint — or a Key Vault v2 key — an agent
 * wallet — awaits this when its vault is closed, instead of dead-ending on a key it cannot open.
 *
 * Two modes, picked per request:
 *   v2  Key Vault v2: a passphrase plus the fixed key signature, nothing stored by Hup. Asked for
 *       when the caller says so, or when the session key is v2. A device that has not seen this
 *       wallet's passphrase asks for it twice. Any length goes: a short PIN or a long sentence.
 *   v1  the original vault: the PIN plus one signature, for session keys not yet upgraded.
 * A wrong PIN or passphrase keeps the dialog open for another try; the bad master is dropped
 * first, or every later vault feature in this tab would quietly use it.
 */
export default function VaultUnlockDialog() {
  const dialogRef = useRef(null)
  const resolverRef = useRef(null)
  const { address } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const { signTypedDataAsync } = useSignTypedData()

  const [request, setRequest] = useState(null)
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [isFirstOnDevice, setIsFirstOnDevice] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [isRevealed, setIsRevealed] = useState(false)
  const [remember, setRemember] = useState(false)
  const [hasSavedPassphrase, setHasSavedPassphrase] = useState(false)

  const isV2 = request?.version === 'v2'
  const needsConfirm = isV2 && isFirstOnDevice
  const noun = 'password'
  const fieldId = useId()

  useEffect(
    () =>
      setVaultUnlockHandler(
        (context) =>
          new Promise((resolve, reject) => {
            resolverRef.current = { resolve, reject }
            // An explicit version wins; otherwise the session key's own vault decides
            const version = context?.version ?? getBurnerVersion()
            setRequest({ ...(context ?? {}), version })
            setPin('')
            setConfirmPin('')
            // First use on this device asks twice: a typo would silently open different keys
            setIsFirstOnDevice(version === 'v2' && !hasDeviceCheck(address))
            setErrorMsg('')
            setIsRevealed(false)
            setRemember(false)
            setHasSavedPassphrase(false)
            setIsBusy(false)
            dialogRef.current?.open()
          }),
      ),
    [address],
  )

  const settle = (fn) => {
    const resolver = resolverRef.current
    resolverRef.current = null
    setPin('')
    setConfirmPin('')
    setRequest(null)
    dialogRef.current?.close()
    fn?.(resolver)
  }

  const cancel = () => {
    settle((resolver) => {
      const err = new Error('Vault unlock cancelled')
      err.code = 4001
      resolver?.reject(err)
    })
  }

  // Opens the session key with whatever is now unlocked. A device with no session key still has
  // an unlocked vault, and vault consumers that want no burner at all (agents, gated-content keys)
  // must not be turned away by its absence; callers that need the burner fail later, by name.
  const openSessionKey = async () => {
    try {
      await unlockBurnerFromCachedMasters()
    } catch (unlockErr) {
      if (['NO_SESSION_KEY', 'VAULT_LOCKED'].includes(unlockErr?.code)) return
      if (unlockErr?.code === 'WRONG_PIN') {
        if (getBurnerVersion() === 'v2') rejectMasterV2()
        else clearMasterSecret()
      }
      throw unlockErr
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!pin) {
      setErrorMsg('Enter your password.')
      return
    }
    if (needsConfirm && pin !== confirmPin) {
      setErrorMsg('The passwords don’t match.')
      return
    }
    if (!address) {
      setErrorMsg('Connect your wallet first.')
      return
    }

    setIsBusy(true)
    setErrorMsg('')
    try {
      if (isV2) await unlockMasterV2({ address, passphrase: pin, signTypedDataAsync, signMessageAsync })
      else await unlockMaster(address, pin, signMessageAsync)
      await openSessionKey()
      if (remember && request?.socialSession) {
        try {
          await rememberUnlockedBurner(request.socialSession)
        } catch {
          toast('Unlocked for this tab only. This browser could not save the session.', 'info')
        }
      }
      settle((resolver) => resolver?.resolve(true))
    } catch (err) {
      setIsBusy(false)
      if (err?.code === 'WRONG_PIN' || err?.code === 'WRONG_PASSPHRASE') {
        setPin('')
        setConfirmPin('')
        // A session key that disagrees with a brand-new device check means the same typo twice
        setIsFirstOnDevice(isV2 && !hasDeviceCheck(address))
        setErrorMsg('Wrong password. Try again.')
        return // stay open for another attempt
      }
      if (err?.code === 'PASSPHRASE_TOO_SHORT') {
        setErrorMsg('Enter your password.')
        return
      }
      if (err?.code === 'NONDETERMINISTIC_SIGNER') {
        setErrorMsg(err.message)
        return
      }
      // A locked wallet, or one switched to another account: fixable in the wallet, so the dialog
      // stays open for another try once it is
      if (isUnauthorizedAccount(err)) {
        setErrorMsg(describeWalletError(err))
        return
      }
      // A rejected signature is the user backing out, not a failure worth reporting upstream
      // any differently than the Cancel button
      if (err?.code === 4001 || err?.name === 'UserRejectedRequestError') {
        cancel()
        return
      }
      settle((resolver) => resolver?.reject(err))
    }
  }

  // A first setup also waits for the owner to say the passphrase is saved: nothing can recover it
  const ready = pin.length > 0 && (!needsConfirm || (confirmPin.length > 0 && hasSavedPassphrase))
  const title = needsConfirm ? 'Create a password' : 'Enter your password'

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.vaultUnlock}
      aria-label={title}
      onClick={(e) => e.stopPropagation()}
      onCancel={(e) => {
        // Esc is a cancel, not a dismissal — the caller is awaiting an answer either way
        e.preventDefault()
        if (!isBusy) cancel()
      }}
      onClose={(e) => e.stopPropagation()}
    >
      <form className={styles.vaultUnlock__body} onSubmit={submit}>
        <header className={styles.vaultUnlock__header}>
          <span className={styles.vaultUnlock__badge} aria-hidden="true">
            <LockKeyIcon size={20} weight="duotone" />
          </span>
          <div className={styles.vaultUnlock__heading}>
            <h3 className={styles.vaultUnlock__title}>{title}</h3>
            <p className={styles.vaultUnlock__subtitle}>
              {request?.reason ? <strong>{request.reason}</strong> : 'This action'} needs your password
            </p>
          </div>
          <button type="button" onClick={cancel} disabled={isBusy} aria-label="Cancel" className={styles.vaultUnlock__close}>
            <XIcon size={18} />
          </button>
        </header>

        <div className={styles.vaultUnlock__field}>
          <label htmlFor={fieldId} className={styles.vaultUnlock__label}>
            {needsConfirm ? 'New password' : 'Password'}
          </label>
          <div className={styles.vaultUnlock__control}>
            <input
              id={fieldId}
              className={clsx(styles.vaultUnlock__input, errorMsg && styles['vaultUnlock__input--invalid'])}
              type={isRevealed ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder="Password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value)
                setErrorMsg('')
              }}
              disabled={isBusy}
              autoFocus
            />
            <button
              type="button"
              className={styles.vaultUnlock__reveal}
              onClick={() => setIsRevealed((shown) => !shown)}
              aria-label={isRevealed ? `Hide ${noun}` : `Show ${noun}`}
              aria-pressed={isRevealed}
              disabled={isBusy}
            >
              {isRevealed ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
            </button>
          </div>
          {needsConfirm && (
            <input
              className={styles.vaultUnlock__input}
              type={isRevealed ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              aria-label="Repeat password"
              placeholder="Repeat password"
              value={confirmPin}
              onChange={(e) => {
                setConfirmPin(e.target.value)
                setErrorMsg('')
              }}
              disabled={isBusy}
            />
          )}
          <p className={styles.vaultUnlock__hint}>
            {needsConfirm
              ? 'Your wallet will ask you to sign twice. It’s free and can’t move your money.'
              : 'Your wallet will ask you to sign once. It’s free and can’t move your money.'}
          </p>
        </div>

        {needsConfirm && (
          <div className={styles.vaultUnlock__warning} role="note">
            <WarningIcon size={18} weight="fill" aria-hidden="true" />
            <div>
              <strong>Save this password.</strong> We don&rsquo;t keep a copy, so we can&rsquo;t reset it. If you lose it, your agents
              and the money in their wallets are lost.
              <label className={styles.vaultUnlock__ack}>
                <input type="checkbox" checked={hasSavedPassphrase} onChange={(e) => setHasSavedPassphrase(e.target.checked)} disabled={isBusy} />
                I saved my password
              </label>
            </div>
          </div>
        )}

        {request?.socialSession && (
          <div>
            <label className={styles.vaultUnlock__ack}>
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} disabled={isBusy} />
              Remember this browser for up to 1 year
            </label>
            <p className={styles.vaultUnlock__hint}>
              Anyone using this browser with your account can post, edit, delete, like and vote without your password until the session ends.
            </p>
          </div>
        )}

        {errorMsg && (
          <p className={styles.vaultUnlock__error} role="alert">
            {errorMsg}
          </p>
        )}

        <div className={styles.vaultUnlock__actions}>
          <button type="button" onClick={cancel} disabled={isBusy} className={styles.vaultUnlock__cancel}>
            Cancel
          </button>
          <button type="submit" disabled={isBusy || !ready} className={styles.vaultUnlock__unlock}>
            {isBusy ? 'Check your wallet…' : needsConfirm ? 'Create' : 'Continue'}
          </button>
        </div>
      </form>
    </NativeDialog>
  )
}
