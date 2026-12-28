'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useChainId, useSignMessage } from 'wagmi'
import { CheckCircleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { checkUsername, claimUsername, requestAuthNonce } from '@/lib/api'
import { serverNow } from '@/lib/serverClock'
import { USERNAME_MAX_LENGTH, usernameClaimMessage, usernameKey, validateUsername } from '@/lib/username'
import { toast } from '@/components/NextToast'
import Field from '@/components/ui/Field'
import clsx from 'clsx'
import styles from './UsernameField.module.scss'

const CHECK_DEBOUNCE_MS = 400

/**
 * Username
 * Claiming a handle is its own transaction, not part of the profile form it sits in: it takes a
 * signature, and it either succeeds outright or leaves everything exactly as it was. So it saves
 * itself, through its own button, and never rides the form's submit.
 *
 * @param {Object} props
 * @param {string} props.address The wallet claiming — the only one that can sign for this handle.
 * @param {string|null} [props.username] The handle it already holds, if any.
 * @param {string} [props.suggestion] What to start the field with when there is no handle yet.
 * @param {boolean} [props.autoFocus] For a surface whose whole purpose is this field.
 * @param {string} [props.label] Overrides the field label. The username prompt shows none.
 * @param {boolean} [props.inDialog] The username prompt's own look, with a full-width claim action.
 *   Anywhere else this is one of the shared boxed fields.
 * @param {boolean} [props.enabled] Pause availability checks while the prompt is closed.
 * @param {() => void} [props.onChooseOwn] Offer a suggested handle with a separate custom option.
 * @param {(username: string) => void} [props.onClaimed] Called with the new handle once it is saved.
 */
export default function UsernameField({
  address, username, suggestion = '', autoFocus = false, label = 'Username', onClaimed,
  inDialog = false, enabled = true, onChooseOwn,
}) {
  const inputId = useId()
  const hintId = useId()
  const [draft, setDraft] = useState(null)
  const [answer, setAnswer] = useState(null)
  const [isClaiming, setIsClaiming] = useState(false)
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()
  const value = draft ?? (username || suggestion || '')
  const held = usernameKey(username)
  const typed = usernameKey(value)
  const validation = validateUsername(typed)
  const needsCheck = enabled && typed && typed !== held
  let status = { state: 'idle' }
  if (needsCheck) {
    if (!validation.ok) status = { state: 'invalid', message: validation.error }
    else if (answer?.key === typed && answer.address === address) status = answer
    else status = { state: 'checking', message: 'Checking…' }
  }
  const canClaim = status.state === 'available' && !isClaiming
  const hasError = status.state === 'taken' || status.state === 'invalid'

  useEffect(() => {
    if (!needsCheck || !validation.ok) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const result = await checkUsername(typed, address)
      if (cancelled) return
      setAnswer({
        key: typed,
        address,
        state: result.available ? 'available' : 'taken',
        message: result.available ? `@${typed} is available` : result.error || 'That username is taken',
      })
    }, CHECK_DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [typed, needsCheck, validation.ok, address])

  const handleClaim = useCallback(async () => {
    const shape = validateUsername(value)
    if (!shape.ok || !address) return

    setIsClaiming(true)
    try {
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Could not start the claim')

      const issuedAt = serverNow()
      const signature = await signMessageAsync({
        message: usernameClaimMessage({ username: shape.key, address, nonce, issuedAt }),
      })

      const saved = await claimUsername({ address, username: shape.display, nonce, issuedAt, signature, chainId })
      if (!saved.success) {
        setAnswer({ key: shape.key, address, state: 'taken', message: saved.error })
        return
      }

      setDraft(null)
      setAnswer(null)
      toast(`You are @${usernameKey(saved.username)}`, 'success')
      onClaimed?.(saved.username)
    } catch (error) {
      /* A rejected signature is a decision, not a failure — it needs no error shouted at it. */
      const rejected = /rejected|denied|User rejected/i.test(error?.shortMessage || error?.message || '')
      if (!rejected) {
        console.error('Username claim error:', error)
        toast(error?.message || 'Could not claim that username', 'error')
      }
    } finally {
      setIsClaiming(false)
    }
  }, [value, address, chainId, signMessageAsync, onClaimed])

  const claimLabel = onChooseOwn ? `Claim @${typed}` : inDialog ? 'Claim username' : held ? 'Change' : 'Claim'
  const claimButton = (
    <button
      type="button"
      className={styles.username__claim}
      onClick={handleClaim}
      disabled={!canClaim}
      aria-describedby={onChooseOwn && hasError ? hintId : undefined}
    >
      {isClaiming ? 'Signing…' : onChooseOwn && status.state === 'checking' ? 'Checking availability…' : claimLabel}
    </button>
  )
  const hintText = status.message || (held ? `hup.social/@${held}` : 'Letters, numbers and underscores.')
  const hintIcon =
    status.state === 'available' ? (
      <CheckCircleIcon size={15} weight="fill" aria-hidden="true" />
    ) : (
      hasError && <WarningCircleIcon size={15} weight="fill" aria-hidden="true" />
    )
  const hint = (
    <p
      id={hintId}
      className={clsx(styles.username__hint, status.state !== 'idle' && styles[`username__hint--${status.state}`])}
      role={hasError ? 'alert' : 'status'}
    >
      {hintIcon}
      {hintText}
    </p>
  )

  if (onChooseOwn) {
    return (
      <div className={clsx(styles.username, styles['username--dialog'])}>
        {hasError && hint}
        {claimButton}
        <button type="button" className={styles.username__choose} disabled={isClaiming} onClick={onChooseOwn}>
          Choose my own
        </button>
      </div>
    )
  }

  const prefix = (
    <span className={styles.username__prefix} aria-hidden="true">
      @
    </span>
  )
  const inputProps = {
    'aria-invalid': hasError,
    readOnly: isClaiming,
    type: 'text',
    value,
    onChange: (event) => {
      const next = event.target.value.replace(/^@+/, '')
      if (usernameKey(next) !== typed) setAnswer(null)
      setDraft(next)
    },
    placeholder: 'yourname',
    maxLength: USERNAME_MAX_LENGTH,
    autoComplete: 'off',
    autoCapitalize: 'none',
    spellCheck: false,
    autoFocus,
    /* Enter claims rather than submitting the form this field may be sitting inside */
    onKeyDown: (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      if (canClaim) handleClaim()
    },
  }

  if (!inDialog) {
    const line = (
      <span className={clsx(styles.username__line, styles[`username__line--${status.state}`])} role={hasError ? 'alert' : 'status'}>
        {hintIcon}
        {hintText}
      </span>
    )

    return (
      <Field id={inputId} label={label} hint={!hasError && line} error={hasError && line} trailing={needsCheck && claimButton}>
        {({ describedBy }) => (
          <span className={styles.username__value}>
            {prefix}
            {/* Named, so the form around it can see a handle that was typed and never claimed */}
            <input {...inputProps} id={inputId} name="handle" aria-describedby={describedBy} className={styles.username__input} />
          </span>
        )}
      </Field>
    )
  }

  return (
    <div className={clsx(styles.username, styles['username--dialog'])}>
      <div className={clsx(styles.username__inputWrap, status.state !== 'idle' && styles[`username__inputWrap--${status.state}`])}>
        {prefix}
        <input {...inputProps} id={inputId} aria-label="Username" aria-describedby={hintId} className={styles.username__input} />
      </div>
      {hint}
      {claimButton}
    </div>
  )
}
