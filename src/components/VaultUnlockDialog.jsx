'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useConnection, useSignMessage, useSignTypedData } from 'wagmi'
import clsx from 'clsx'
import { ArrowSquareOutIcon, EyeIcon, EyeSlashIcon, LockKeyIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { rememberUnlockedBurner } from '@/lib/burnerStorage'
import { toast } from '@/components/NextToast'
import { getBurnerVersion, unlockBurnerFromCachedMasters, unlockBurnerWithMaster } from '@/lib/burnerSession'
import { clearMasterSecret, unlockMaster } from '@/lib/securityVault'
import { adoptMasterV2, hasDeviceCheck, unlockMasterV2 } from '@/lib/keyVaultV2'
import { describeWalletError, isUnauthorizedAccount } from '@/lib/walletErrors'
import { setVaultUnlockHandler } from '@/lib/vaultUnlockBus'
import styles from './VaultUnlockDialog.module.scss'

// An app on an iPhone's home screen shares neither its wallet nor its storage with a browser tab
const isHomeScreenApp = () => navigator.standalone === true

/**
 * The app-wide vault unlock, mounted once in the shell and reached through the same
 * promise-shaped handler bus the embedded wallet's tx confirm uses. Anything that needs the
 * session key — batch like, a sponsored write, a gasless mint — or a Key Vault v2 key — an agent
 * wallet — awaits this when its vault is closed, instead of dead-ending on a key it cannot open.
 *
 * Two modes, picked per request:
 *   v2  Key Vault v2: a passphrase plus the fixed key signature, nothing stored by Hup. Asked for
 *       when the caller says so, or when the session key is v2. A device that has not seen this
 *       wallet's passphrase asks for it twice, unless the caller can tell whether it is right
 *       (`opens`). Any length goes: a short PIN or a long sentence. `isNew` is a caller starting
 *       over with another one. Both get the master itself, as {masterHex}: it may not be the one
 *       this device's vault goes by (lib/keyVaultV2.js).
 *   v1  the original vault: the PIN plus one signature, for session keys not yet upgraded.
 * A wrong PIN or passphrase keeps the dialog open for another try.
 *
 * Nobody can reset a passphrase, so "Forgot your password?" is about going on without it, which
 * depends on what is waiting:
 *   canForget  the caller takes over: it is rejected with code PASSWORD_FORGOTTEN
 *   forgotten  {text, href, label}: what is lost with it, and the page with the way on, if there is one.
 *              It opens in a tab of its own: what is typed on this one stays, and so does the question,
 *              ready for the new password
 *   neither    something new is being made, which can just as well have another passphrase
 */
export default function VaultUnlockDialog() {
  const dialogRef = useRef(null)
  const inputRef = useRef(null)
  const resolverRef = useRef(null)
  const { address } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const { signTypedDataAsync } = useSignTypedData()

  const [request, setRequest] = useState(null)
  // The fields are only on the page while they are asked for: this dialog is mounted on every one of
  // them, and a password manager would take each for a sign-in form
  const [isShown, setIsShown] = useState(false)
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [isFirstOnDevice, setIsFirstOnDevice] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [isRevealed, setIsRevealed] = useState(false)
  const [remember, setRemember] = useState(false)
  const [hasSavedPassphrase, setHasSavedPassphrase] = useState(false)
  // Forgotten, and then: another one is being chosen for what was asked for
  const [isForgotten, setIsForgotten] = useState(false)
  const [isReplacing, setIsReplacing] = useState(false)

  const isV2 = request?.version === 'v2'
  const isNew = Boolean(request?.isNew) || isReplacing
  const needsConfirm = isV2 && (isNew || (isFirstOnDevice && !request?.opens))
  const canForget = !needsConfirm && Boolean(request?.canForget || request?.forgotten || request?.makesNew)
  // A passphrase nothing can vouch for is signed for twice, and the caller may need one of its own
  const signatures = (isV2 && isFirstOnDevice && !request?.opens ? 2 : 1) + (request?.signsAfter ?? 0)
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
            // Whoever names v2 but nothing it should open is making something with it
            setRequest({ ...(context ?? {}), version, isNamed: Boolean(context?.version), makesNew: context?.version === 'v2' && !context.opens })
            setPin('')
            setConfirmPin('')
            // First use on this device asks twice: a typo would silently open different keys
            setIsFirstOnDevice(version === 'v2' && !hasDeviceCheck(address))
            setErrorMsg('')
            setIsRevealed(false)
            setRemember(false)
            setHasSavedPassphrase(false)
            setIsForgotten(false)
            setIsReplacing(false)
            setIsBusy(false)
            setIsShown(true)
            dialogRef.current?.open()
          }),
      ),
    [address],
  )

  // The field is switched off while a password is checked, which takes the focus with it
  useEffect(() => {
    if (errorMsg && !isBusy) inputRef.current?.focus()
  }, [errorMsg, isBusy])

  const settle = (fn) => {
    const resolver = resolverRef.current
    resolverRef.current = null
    setPin('')
    setConfirmPin('')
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

  const forget = () => {
    setPin('')
    setErrorMsg('')
    if (!request.canForget) {
      setIsForgotten(true)
      return
    }
    settle((resolver) => {
      const err = new Error('Password forgotten')
      err.code = 'PASSWORD_FORGOTTEN'
      resolver?.reject(err)
    })
  }

  const replace = () => {
    setIsReplacing(true)
    setIsForgotten(false)
  }

  // Opens the session key along with the vault, when it is one the vault opens. A caller that needs it
  // had the passphrase held against it already (`opens`), and nobody else is turned away by one that
  // is missing or was made with another passphrase. Only a v1 PIN has nothing else to be checked by.
  const openSessionKey = async (masterHex) => {
    try {
      if (masterHex && getBurnerVersion() === 'v2') await unlockBurnerWithMaster(masterHex, 'v2')
      else await unlockBurnerFromCachedMasters()
    } catch (unlockErr) {
      if (masterHex || ['NO_SESSION_KEY', 'VAULT_LOCKED'].includes(unlockErr?.code)) return
      if (unlockErr?.code === 'WRONG_PIN') clearMasterSecret()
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
      let answer = true
      let masterHex = null
      // Whoever names no vault means the in-app wallet's, and that one may have been replaced since, from another tab
      if (isV2 || (!request.isNamed && getBurnerVersion() === 'v2')) {
        const { opens } = request
        masterHex = (await unlockMasterV2({ address, passphrase: pin, signTypedDataAsync, signMessageAsync, opens, isNew })).masterHex
        if (isReplacing) await adoptMasterV2(address, masterHex)
        if (opens || request.isNew) answer = { masterHex }
      } else {
        await unlockMaster(address, pin, signMessageAsync)
      }
      // A new passphrase is not the vault's until its caller says so, so there is nothing to open with it yet
      if (!request.isNew) await openSessionKey(masterHex)
      if (remember && request?.socialSession) {
        try {
          await rememberUnlockedBurner(request.socialSession)
        } catch {
          toast('Unlocked for this tab only. This browser could not save the session.', 'info')
        }
      }
      settle((resolver) => resolver?.resolve(answer))
    } catch (err) {
      setIsBusy(false)
      if (err?.code === 'WRONG_PIN' || err?.code === 'WRONG_PASSPHRASE') {
        setPin('')
        setConfirmPin('')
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
  const title = isForgotten ? 'Forgot your password?' : needsConfirm ? 'Create a password' : 'Enter your password'

  const header = (
    <header className={styles.vaultUnlock__header}>
      <span className={styles.vaultUnlock__badge} aria-hidden="true">
        <LockKeyIcon size={20} weight="duotone" />
      </span>
      <div className={styles.vaultUnlock__heading}>
        <h3 className={styles.vaultUnlock__title}>{title}</h3>
        <p className={styles.vaultUnlock__subtitle}>
          {request?.reason ? <strong>{request.reason}</strong> : 'This action'} needs {needsConfirm ? 'a' : 'your'} password
        </p>
      </div>
      <button type="button" onClick={cancel} disabled={isBusy} aria-label="Cancel" className={styles.vaultUnlock__close}>
        <XIcon size={18} />
      </button>
    </header>
  )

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
      onClose={(e) => {
        e.stopPropagation()
        // Closed by the browser, which may skip the cancel event: whoever is waiting still gets an answer
        if (resolverRef.current) cancel()
      }}
      onExited={() => {
        // Not before: the words would change while the dialog is still fading
        setIsShown(false)
        setRequest(null)
      }}
    >
      {isShown && isForgotten && (
        <div className={styles.vaultUnlock__body}>
          {header}
          <p className={styles.vaultUnlock__text} id={`${fieldId}-forgotten`}>
            Nobody can look it up or reset it, not even Hup.{' '}
            {request?.forgotten?.text ??
              'You can choose a new password for what you make from now on. Messages, agents and an in-app wallet from before still need the old one.'}
          </p>
          <div className={styles.vaultUnlock__actions}>
            <button
              type="button"
              onClick={() => setIsForgotten(false)}
              className={styles.vaultUnlock__cancel}
              aria-describedby={`${fieldId}-forgotten`}
              autoFocus
            >
              Back
            </button>
            {request?.forgotten?.href ? (
              <Link
                href={request.forgotten.href}
                {...(isHomeScreenApp()
                  ? { onClick: cancel }
                  : { target: '_blank', onClick: () => setIsForgotten(false), 'aria-label': `${request.forgotten.label} (opens in a new tab)` })}
                className={styles.vaultUnlock__unlock}
              >
                {request.forgotten.label}
                {!isHomeScreenApp() && <ArrowSquareOutIcon size={16} aria-hidden="true" />}
              </Link>
            ) : (
              request?.makesNew && (
                <button type="button" onClick={replace} className={styles.vaultUnlock__unlock}>
                  Choose a new one
                </button>
              )
            )}
          </div>
        </div>
      )}

      {isShown && !isForgotten && (
        <form className={styles.vaultUnlock__body} onSubmit={submit}>
          {/* Files the password under this wallet in a password manager, which is asked to keep it:
              nobody can reset it, so remembering it is worth every help there is */}
          <input type="text" name="username" autoComplete="username" value={address ?? ''} readOnly hidden />
          {header}

          <div className={styles.vaultUnlock__field}>
            <label htmlFor={fieldId} className={styles.vaultUnlock__label}>
              {needsConfirm ? 'New password' : 'Password'}
            </label>
            <div className={styles.vaultUnlock__control}>
              <input
                ref={inputRef}
                id={fieldId}
                name="password"
                className={clsx(styles.vaultUnlock__input, errorMsg && styles['vaultUnlock__input--invalid'])}
                type={isRevealed ? 'text' : 'password'}
                autoComplete={needsConfirm ? 'new-password' : 'current-password'}
                aria-invalid={Boolean(errorMsg)}
                aria-describedby={errorMsg ? `${fieldId}-error` : undefined}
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
                name="password-again"
                className={styles.vaultUnlock__input}
                type={isRevealed ? 'text' : 'password'}
                autoComplete="new-password"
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
            {errorMsg && (
              <p className={styles.vaultUnlock__error} id={`${fieldId}-error`} role="alert">
                {errorMsg}
              </p>
            )}
            {canForget && (
              <button type="button" className={styles.vaultUnlock__forgot} onClick={forget} disabled={isBusy}>
                Forgot your password?
              </button>
            )}
            <p className={styles.vaultUnlock__hint}>
              Your wallet will ask you to sign {['once', 'twice', 'three times'][signatures - 1]}. It’s free and can’t move your money.
            </p>
            {request?.note && <p className={styles.vaultUnlock__hint}>{request.note}</p>}
          </div>

          {needsConfirm && (
            <div className={styles.vaultUnlock__warning} role="note">
              <WarningIcon size={18} weight="fill" aria-hidden="true" />
              <div>
                <strong>Save this password.</strong> We don&rsquo;t keep a copy, so we can&rsquo;t reset it.{' '}
                {request?.ifLost ?? 'If you lose it, your agents and the money in their wallets are lost.'}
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

          <div className={styles.vaultUnlock__actions}>
            <button type="button" onClick={cancel} disabled={isBusy} className={styles.vaultUnlock__cancel}>
              Cancel
            </button>
            <button type="submit" disabled={isBusy || !ready} className={styles.vaultUnlock__unlock}>
              {isBusy ? 'Check your wallet…' : needsConfirm ? 'Create' : 'Continue'}
            </button>
          </div>
        </form>
      )}
    </NativeDialog>
  )
}
