'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useConnection, useSignMessage, useSignTypedData } from 'wagmi'
import clsx from 'clsx'
import { EyeIcon, EyeSlashIcon, LockKeyIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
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
  const [hasSavedPassphrase, setHasSavedPassphrase] = useState(false)

  const isV2 = request?.version === 'v2'
  const needsConfirm = isV2 && isFirstOnDevice
  const noun = isV2 ? 'passphrase' : 'PIN'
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
      setErrorMsg(`Enter your ${noun}.`)
      return
    }
    if (needsConfirm && pin !== confirmPin) {
      setErrorMsg(`The ${noun}s do not match.`)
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
      settle((resolver) => resolver?.resolve(true))
    } catch (err) {
      setIsBusy(false)
      if (err?.code === 'WRONG_PIN' || err?.code === 'WRONG_PASSPHRASE') {
        setPin('')
        setConfirmPin('')
        // A session key that disagrees with a brand-new device check means the same typo twice
        setIsFirstOnDevice(isV2 && !hasDeviceCheck(address))
        setErrorMsg(`That ${noun} does not open your vault.`)
        return // stay open for another attempt
      }
      if (err?.code === 'NONDETERMINISTIC_SIGNER' || err?.code === 'PASSPHRASE_TOO_SHORT') {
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
  const title = isV2 ? (needsConfirm ? 'Set up your Key Vault' : 'Unlock your Key Vault') : 'Unlock your vault'

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.vaultUnlock}
      aria-label={isV2 ? 'Unlock Key Vault' : 'Unlock original vault'}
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
              {request?.reason ? <strong>{request.reason}</strong> : 'This action'} needs your {isV2 ? 'Key Vault' : 'vault'}
            </p>
          </div>
          <button type="button" onClick={cancel} disabled={isBusy} aria-label="Cancel" className={styles.vaultUnlock__close}>
            <XIcon size={18} />
          </button>
        </header>

        <div className={styles.vaultUnlock__field}>
          <label htmlFor={fieldId} className={styles.vaultUnlock__label}>
            {isV2 ? (needsConfirm ? 'Choose a passphrase' : 'Passphrase') : 'Vault PIN'}
          </label>
          <div className={styles.vaultUnlock__control}>
            <input
              id={fieldId}
              className={clsx(styles.vaultUnlock__input, errorMsg && styles['vaultUnlock__input--invalid'])}
              type={isRevealed ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder={isV2 ? 'Any PIN or phrase you like' : 'Enter your PIN'}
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
              aria-label="Confirm passphrase"
              placeholder="Type it again"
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
              ? 'First time on this device, so your wallet asks for the same signature twice. It cannot move funds.'
              : 'You’ll confirm one signature in your wallet. It cannot move funds, and this tab stays unlocked.'}
          </p>
        </div>

        {needsConfirm && (
          <div className={styles.vaultUnlock__warning} role="note">
            <WarningIcon size={18} weight="fill" aria-hidden="true" />
            <div>
              <strong>We can&rsquo;t recover a lost passphrase.</strong> Hup never stores it, so nobody can reset it. Lose it and your
              agents, their wallets and anything they hold are gone for good.
              <label className={styles.vaultUnlock__ack}>
                <input type="checkbox" checked={hasSavedPassphrase} onChange={(e) => setHasSavedPassphrase(e.target.checked)} disabled={isBusy} />
                I&rsquo;ve saved my passphrase somewhere safe
              </label>
            </div>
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
            {isBusy ? 'Check your wallet…' : needsConfirm ? 'Set up' : 'Unlock'}
          </button>
        </div>
      </form>
    </NativeDialog>
  )
}
