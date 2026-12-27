'use client'

/**
 * @file components/ReportSheet.jsx
 * @description Reports what is not a post: an intro, a song or an artist (lib/contentReports.js).
 * Posts have a window of their own in Post.jsx.
 */

import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react'
import useSWR from 'swr'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { CONTENT_REPORT_REASON_MAX } from '@/lib/contentReports'
import styles from './ReportSheet.module.scss'

const readCategories = async (url) => (await (await fetch(url)).json()).data ?? []

/**
 * Opened through the ref: `open({ kind, subject, title })`.
 */
const ReportSheet = forwardRef(function ReportSheet(props, ref) {
  const { address } = useActiveWallet()
  const dialogRef = useRef(null)
  const formId = useId()
  const [about, setAbout] = useState(null)
  const [categoryId, setCategoryId] = useState('')
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const { data: categories = [] } = useSWR(about && '/api/v1/reports/categories', readCategories, { revalidateOnFocus: false })

  useImperativeHandle(
    ref,
    () => ({
      open: (subject) => {
        setAbout(subject)
        setCategoryId('')
        setReason('')
        dialogRef.current?.open()
      },
    }),
    [],
  )

  const close = () => dialogRef.current?.close()

  const submit = async (event) => {
    event.preventDefault()
    if (sending || !categoryId) return
    setSending(true)
    try {
      const response = await fetch('/api/v1/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: about.kind, subject: about.subject, reporter_address: address, category_id: Number(categoryId), reason }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) throw new Error(result?.error ?? 'Could not send your report')
      close()
      toast('Thank you. Your report has been sent.', 'success')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <DialogSheet
      ref={dialogRef}
      aria-labelledby={`${formId}-title`}
      lightDismiss={!sending}
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => event.stopPropagation()}
    >
      <DialogSheet.Header title={<span id={`${formId}-title`}>{about?.title ?? 'Report'}</span>} description="Only the Hup team sees who sent it." onClose={close} bordered />
      <DialogSheet.Body className={styles.report}>
        <form id={formId} className={styles.report__form} onSubmit={submit}>
          <SelectField
            label="Reason"
            placeholder="Pick one"
            options={categories.map(({ id, category_name: name }) => ({ value: id, label: name }))}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            required
          />
          <TextField
            multiline
            rows={3}
            label="What is wrong with it? (optional)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={CONTENT_REPORT_REASON_MAX}
          />
        </form>
      </DialogSheet.Body>
      <DialogSheet.Footer>
        <button type="submit" form={formId} className={styles.report__button} disabled={sending}>
          {sending ? 'Sending…' : 'Send report'}
        </button>
      </DialogSheet.Footer>
    </DialogSheet>
  )
})

export default ReportSheet
