'use client'

/**
 * @file app/music/_components/EditorSheet.jsx
 * @description The window that a song or an album is edited in, from whatever page of Hup. It shows the
 * form once the signed-in wallet's own music is there. A press beside it does not close it, so nothing
 * that was typed is lost by accident.
 */

import { createContext, useContext, useEffect, useId, useRef } from 'react'
import { MicrophoneStageIcon } from '@phosphor-icons/react'
import DialogSheet from '@/components/ui/DialogSheet'
import { ContentSpinner } from '@/components/Loading'
import { useMine, useMusicSession } from '@/hooks/useMusic'
import MusicButton from './MusicButton'
import MusicGate from './MusicGate'
import Nothing from './Nothing'
import useCloseOnLeave from './useCloseOnLeave'
import styles from './EditorSheet.module.scss'

const Close = createContext(() => {})

/** For the form in the window: closes it. */
export const useCloseEditor = () => useContext(Close)

const stop = (event) => event.stopPropagation()

/**
 * @param {Object} props
 * @param {string} props.title
 * @param {() => void} props.onExited It is closed and out of sight.
 * @param {(mine: ReturnType<typeof useMine>) => React.ReactNode} props.children An EditorForm, or null
 *   when what is to be edited is not there any more.
 */
export default function EditorSheet({ title, onExited, children }) {
  const titleId = useId()
  const sheet = useRef(null)
  const { session } = useMusicSession()
  const mine = useMine()

  useEffect(() => sheet.current.open(), [])

  const close = () => sheet.current?.close()
  useCloseOnLeave(close)
  const form = session && mine.allowance && children(mine)

  return (
    <DialogSheet ref={sheet} className={styles.sheet} swipeDismiss={false} aria-labelledby={titleId} onExited={onExited} onClick={stop} onClose={stop} onCancel={stop}>
      <DialogSheet.Header title={<span id={titleId}>{title}</span>} onClose={close} bordered />
      {form ? (
        <Close value={close}>{form}</Close>
      ) : (
        <DialogSheet.Body className={styles.wait}>
          <MusicGate>
            {mine.error || mine.allowance ? (
              <Nothing Icon={MicrophoneStageIcon} title={mine.error ? 'Your music did not load' : 'It is not there any more'} action={<MusicButton onClick={mine.error ? () => mine.refresh() : close}>{mine.error ? 'Try again' : 'Close'}</MusicButton>}>
                {mine.error?.message ?? 'It was deleted in the meantime.'}
              </Nothing>
            ) : (
              <ContentSpinner />
            )}
          </MusicGate>
        </DialogSheet.Body>
      )}
    </DialogSheet>
  )
}

/**
 * The form in it, with its buttons always in sight under it.
 * @param {Object} props
 * @param {React.Ref<HTMLFormElement>} props.formRef
 * @param {(event: SubmitEvent) => void} props.onSubmit
 * @param {boolean} props.isSaving
 * @param {string} [props.failure] Why it was not saved.
 * @param {string} [props.save] What the button says.
 * @param {React.ReactNode} props.children
 */
export function EditorForm({ formRef, onSubmit, isSaving, failure, save = 'Save', children }) {
  const id = useId()
  const close = useCloseEditor()
  return (
    <>
      <DialogSheet.Body className={styles.body}>
        <form id={id} ref={formRef} className={styles.form} onSubmit={onSubmit} noValidate>
          {children}
        </form>
      </DialogSheet.Body>
      <DialogSheet.Footer className={styles.foot}>
        {failure && (
          <p className={styles.foot__failure} role="alert">
            {failure}
          </p>
        )}
        <MusicButton onClick={close}>Cancel</MusicButton>
        <MusicButton type="submit" form={id} strong busy={isSaving}>
          {save}
        </MusicButton>
      </DialogSheet.Footer>
    </>
  )
}
