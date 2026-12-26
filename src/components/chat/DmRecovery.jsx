'use client'

/**
 * @file components/chat/DmRecovery.jsx
 * @description What there is to do when the password for messages is forgotten. Nobody can look it
 * up or reset it, so there are two ways on: a recovery code, which any browser where messages are
 * open can show, and starting over, which gives the old messages up.
 *
 * Three pieces: the dialog that takes the code (in front of locked messages), the one that shows it,
 * and the line in the list that offers it before anybody needs it.
 */

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon, CopyIcon, KeyIcon, XIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import NativeDialog from '@/components/ui/NativeDialog'
import { openWithRecoveryCode, recoveryCodeFor } from '@/lib/dm/dmRecovery'
import styles from './DmRecovery.module.scss'

const COPIED_MS = 2000

// On a phone the keyboard would cover the words that say what the box is for
const isFinePointer = () => window.matchMedia('(pointer: fine)').matches

/**
 * The shell both dialogs share. Its close and cancel stop here: React carries them up past the card.
 * Nothing of it is on the page while it is closed, a code least of all.
 */
function Sheet({ ref, title, titleId, onExited, children }) {
  const dialogRef = useRef(null)
  const [isShown, setIsShown] = useState(false)

  useImperativeHandle(ref, () => ({
    open: () => {
      setIsShown(true)
      dialogRef.current?.open()
    },
    close: () => dialogRef.current?.close(),
    isOpen: () => Boolean(dialogRef.current?.isOpen()),
  }))

  return (
    <NativeDialog
      ref={dialogRef}
      lightDismiss
      className={styles.sheet}
      aria-labelledby={titleId}
      onClose={(event) => event.stopPropagation()}
      onCancel={(event) => event.stopPropagation()}
      onExited={() => {
        setIsShown(false)
        onExited?.()
      }}
    >
      {isShown && (
        <>
          <header className={styles.sheet__head}>
            <h3 className={styles.sheet__title} id={titleId}>
              {title}
            </h3>
            <button type="button" className={styles.sheet__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
              <XIcon size={18} weight="bold" aria-hidden="true" />
            </button>
          </header>
          {children}
        </>
      )}
    </NativeDialog>
  )
}

/**
 * For whoever forgot the password.
 * @param {object} props
 * @param {React.Ref<{open: Function}>} props.ref
 * @param {string} props.me
 * @param {boolean} props.hasMessages Without any there is no code either: only a new password to choose.
 * @param {Function} props.onStartOver The owner has given up on the old password.
 */
export function DmForgot({ ref, me, hasMessages, onStartOver }) {
  const id = useId()
  const sheetRef = useRef(null)
  const inputRef = useRef(null)
  const backRef = useRef(null)
  const [isStartingOver, setIsStartingOver] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [isChecking, setIsChecking] = useState(false)

  // Each step takes the other's place, so the focus is carried over to it
  const show = (startingOver) => {
    setIsStartingOver(startingOver)
    requestAnimationFrame(() => (startingOver ? backRef.current : isFinePointer() ? inputRef.current : null)?.focus())
  }

  useImperativeHandle(ref, () => ({
    open: () => {
      setCode('')
      setError(null)
      sheetRef.current?.open()
      show(!hasMessages)
    },
  }))

  const submit = async (event) => {
    event.preventDefault()
    if (isChecking) return
    setIsChecking(true)
    setError(null)
    try {
      await openWithRecoveryCode(me, code)
      toast('Your messages are open on this browser', 'success')
    } catch (failure) {
      // An answer from the code itself says what is wrong; anything else is the way to the server
      setError(failure?.code ? failure.message : 'The code could not be checked. Check your connection, then try again.')
      inputRef.current?.focus()
    } finally {
      setIsChecking(false)
    }
  }

  return (
    <Sheet
      ref={sheetRef}
      titleId={`${id}-title`}
      title={isStartingOver ? 'Start over with a new password?' : 'Forgot your password?'}
      onExited={() => setCode('')}
    >
      {isStartingOver ? (
        <>
          <p className={styles.sheet__text}>
            {hasMessages
              ? 'You lose the messages you have now, for good. That includes any that are still open on another phone or browser.'
              : 'Nobody can look up or reset the old one, not even Hup. You have no messages yet, so you lose none.'}
          </p>
          <p className={styles.sheet__text}>
            {hasMessages && 'People can write to you again right away. '}
            An in-app wallet or agents you made with the old password still need that one.
          </p>
          <div className={styles.sheet__answers}>
            <button
              ref={backRef}
              type="button"
              className={clsx(styles.sheet__button, styles['sheet__button--quiet'])}
              onClick={() => (hasMessages ? show(false) : sheetRef.current?.close())}
            >
              {hasMessages ? 'Go back' : 'Cancel'}
            </button>
            <button
              type="button"
              className={clsx(styles.sheet__button, hasMessages && styles['sheet__button--danger'])}
              onClick={() => {
                sheetRef.current?.close()
                onStartOver()
              }}
            >
              Start over
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <p className={styles.sheet__text}>Nobody can look it up or reset it, not even Hup. A recovery code opens your messages without it.</p>
          <label className={styles.sheet__label} htmlFor={`${id}-code`}>
            Recovery code
          </label>
          <input
            ref={inputRef}
            id={`${id}-code`}
            name="recovery-code"
            type="text"
            className={clsx(styles.sheet__input, error && styles['sheet__input--wrong'])}
            value={code}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            // The browser would otherwise keep it among the things typed into forms, readable by anyone
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
            onChange={(event) => {
              setCode(event.target.value)
              setError(null)
            }}
          />
          {error && (
            <p className={styles.sheet__error} id={`${id}-error`} role="alert">
              {error}
            </p>
          )}
          <p className={styles.sheet__hint} id={`${id}-hint`}>
            Are your messages still open on another phone or browser? Get the code there: press the padlock at the top of Messages, then “Recovery code”.
          </p>
          <button type="submit" className={styles.sheet__button} disabled={isChecking || !code.trim()}>
            {isChecking ? 'Opening…' : 'Open messages'}
          </button>
          <button type="button" className={styles.sheet__aside} onClick={() => show(true)} disabled={isChecking}>
            No code? Start over with a new password
          </button>
        </form>
      )}
    </Sheet>
  )
}

/**
 * Shows the code. Its sealed copy of the key is stored before the code is on screen, so nobody writes
 * down one that opens nothing.
 * @param {object} props
 * @param {React.Ref<{open: Function}>} props.ref
 * @param {string} props.me
 * @param {string} props.dmKey
 * @param {Function} props.onShown
 */
export function DmRecoveryCode({ ref, me, dmKey, onShown }) {
  const id = useId()
  const sheetRef = useRef(null)
  const [code, setCode] = useState(null)
  const [hasFailed, setHasFailed] = useState(false)
  const [isCopied, setIsCopied] = useState(false)

  const load = useCallback(async () => {
    setHasFailed(false)
    try {
      const ready = await recoveryCodeFor(me, dmKey)
      // Closed before it was ready: nobody has seen it, so it stays on offer
      if (!sheetRef.current?.isOpen()) return
      setCode(ready)
      onShown()
    } catch {
      setHasFailed(true)
    }
  }, [me, dmKey, onShown])

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setIsCopied(false)
        sheetRef.current?.open()
        load()
      },
    }),
    [load]
  )

  useEffect(() => {
    if (!isCopied) return undefined
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [isCopied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setIsCopied(true)
    } catch {
      toast('Could not copy the code. Select it and copy it by hand.', 'error')
    }
  }

  return (
    <Sheet ref={sheetRef} titleId={`${id}-title`} title="Your recovery code" onExited={() => setCode(null)}>
      <p className={styles.sheet__text}>It opens your messages on any phone or browser, without your password.</p>
      <div className={styles.sheet__code} aria-busy={!code && !hasFailed}>
        {code ? <code>{code}</code> : hasFailed ? <span role="alert">The code could not be prepared</span> : <ContentSpinner size={20} />}
      </div>
      {/* Outside the button: a change of its own words is not reliably read out */}
      <p className={styles.sheet__spoken} role="status">
        {isCopied ? 'Code copied' : ''}
      </p>
      {code || !hasFailed ? (
        <button type="button" className={styles.sheet__button} onClick={copy} disabled={!code}>
          {isCopied ? <CheckIcon size={16} weight="bold" aria-hidden="true" /> : <CopyIcon size={16} weight="bold" aria-hidden="true" />}
          {isCopied ? 'Copied' : 'Copy code'}
        </button>
      ) : (
        <button type="button" className={styles.sheet__button} onClick={load}>
          Try again
        </button>
      )}
      <p className={styles.sheet__hint}>
        Keep it as safe as your password, on paper or in a password manager. Whoever has it can read your messages.
      </p>
    </Sheet>
  )
}

/** Offers the code while there is still a way to get it. */
export function DmRecoveryNotice({ onShow, onDismiss }) {
  return (
    <div className={styles.notice} role="note">
      <KeyIcon size={20} weight="fill" className={styles.notice__icon} aria-hidden="true" />
      <div className={styles.notice__words}>
        <strong className={styles.notice__title}>Save your recovery code</strong>
        <span className={styles.notice__text}>It’s the way back in if you forget your password.</span>
      </div>
      <button type="button" className={styles.notice__show} onClick={onShow}>
        Show
      </button>
      <button type="button" className={styles.notice__dismiss} onClick={onDismiss} aria-label="Dismiss" title="Dismiss">
        <XIcon size={14} weight="bold" aria-hidden="true" />
      </button>
    </div>
  )
}
