'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useAppsRefresh } from '@/hooks/useApps'
import AppButton from './AppButton'
import { featuredDay } from './FeatureAppDialog'
import { problemText } from './problemText'
import styles from './RemoveAppDialog.module.scss'

/**
 * Remove App Dialog
 * Asks before an owner's listing goes, since what comes back is a new listing with a new review.
 * `ref.open(app)` opens it.
 * @param {() => void} [props.onRemoved]
 */
const RemoveAppDialog = forwardRef(function RemoveAppDialog({ onRemoved }, ref) {
  const sheetRef = useRef(null)
  const [app, setApp] = useState(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const { session, signIn } = useStocksSession('apps')
  const refresh = useAppsRefresh()

  useImperativeHandle(ref, () => ({
    open: (next) => {
      setApp(next)
      sheetRef.current?.open()
    },
  }))

  const close = () => sheetRef.current?.close()

  const remove = async () => {
    setIsRemoving(true)
    try {
      const token = session ?? (await signIn())
      if (!token) return
      await stocksRequest(`/api/v1/apps/${app.id}`, token, { method: 'DELETE' })
      close()
      toast(`${app.name} is no longer listed`, 'success')
      onRemoved?.()
      await refresh()
    } catch (error) {
      toast(problemText(error), 'error')
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <DialogSheet ref={sheetRef} lightDismiss aria-label={`Remove ${app?.name ?? 'app'}`}>
      <DialogSheet.Header title={`Remove ${app?.name ?? 'app'}?`} />
      <DialogSheet.Body>
        <p className={styles.text}>It leaves Apps right away, and posts that show it will say it’s no longer available. You can list it again later, but it starts over with a new review.</p>
        {app?.featuredUntil && <p className={styles.text}>Its featured spot, paid until {featuredDay(app.featuredUntil)}, goes with it.</p>}
        <div className={styles.actions}>
          <AppButton onClick={close}>Keep it</AppButton>
          <AppButton tone="danger" isBusy={isRemoving} disabled={isRemoving} onClick={remove}>
            Remove
          </AppButton>
        </div>
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default RemoveAppDialog
