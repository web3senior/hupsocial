'use client'

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { CalendarDotsIcon, CaretRightIcon } from '@phosphor-icons/react'
import DialogSheet from '@/components/ui/DialogSheet'
import TextField from '@/components/ui/TextField'
import { SCHEDULE_MAX_AHEAD_S, SCHEDULE_MIN_LEAD_S } from '@/lib/scheduleSignature'
import { fieldsFromDate, inAnHour, quickTimes, unixFromFields } from '@/lib/scheduleTimes'
import { formatFromNow, formatWillSend, localTimeZone, timeZoneLongName } from '@/lib/scheduledPosts'
import styles from './SchedulePostDialog.module.scss'

const hourFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayAndHourFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

const problemWith = (unix, now) => {
  if (unix === null) return 'Pick a date and a time'
  if (unix < now + SCHEDULE_MIN_LEAD_S) return 'Pick a time at least a minute from now'
  if (unix > now + SCHEDULE_MAX_AHEAD_S) return 'Posts can be scheduled up to a year ahead'
  return null
}

// Chrome opens its calendar from the small icon only. A browser that opens it by itself, or not at
// all, loses nothing.
const openPicker = (event) => {
  try {
    event.currentTarget.showPicker?.()
  } catch {
    /* not allowed here: the field still takes typing */
  }
}

/**
 * Schedule Post Dialog
 * Picks when a post goes out: a suggested time, or a date and a time of the author's own, in the
 * zone they are in, which is named so there is no doubt which "2:01 AM" was meant. The caller keeps
 * the result as unix seconds; Confirm here never publishes anything.
 * @param {Object} props
 * @param {number|null} [props.value] The current schedule as unix seconds, or null.
 * @param {string} [props.title]
 * @param {(unixSeconds: number, timeZone: string) => void} props.onConfirm
 * @param {() => void} [props.onClear] Drops the schedule so the post goes out on Post.
 * @param {() => void} [props.onOpenList] Shows a way to the scheduled posts.
 * The ref opens and closes it: `open(unixSeconds)` starts from another time than `value`.
 */
const SchedulePostDialog = forwardRef(function SchedulePostDialog({ value = null, title = 'Schedule post', onConfirm, onClear, onOpenList }, ref) {
  const dialogRef = useRef(null)
  const [fields, setFields] = useState(null)
  // When the window was last looked at, in unix seconds. The limits and "in 9 hours" count from here
  const [now, setNow] = useState(0)
  const zone = useMemo(localTimeZone, [])
  const zoneName = useMemo(() => timeZoneLongName(zone), [zone])
  const picks = useMemo(() => (now ? quickTimes(new Date(now * 1000)) : []), [now])

  const look = () => {
    const seconds = Math.floor(Date.now() / 1000)
    setNow(seconds)
    return seconds
  }

  const pick = (next) => {
    look()
    setFields((current) => ({ ...current, ...next }))
  }

  useImperativeHandle(ref, () => ({
    open: (at = value) => {
      const seconds = look()
      setFields(fieldsFromDate(at ? new Date(at * 1000) : inAnHour(new Date(seconds * 1000))))
      dialogRef.current?.open()
    },
    close: () => dialogRef.current?.close(),
  }))

  const unix = fields ? unixFromFields(fields) : null
  const problem = problemWith(unix, now)

  const confirm = () => {
    // The window can sit open until the time it shows has passed
    if (problemWith(unix, look())) return
    onConfirm?.(unix, zone)
    dialogRef.current?.close()
  }

  const clear = () => {
    onClear?.()
    dialogRef.current?.close()
  }

  return (
    <DialogSheet
      ref={dialogRef}
      aria-label={title}
      lightDismiss
      onClick={(event) => event.stopPropagation()}
      // Nested inside the composer's own dialog — React re-dispatches close/cancel up the
      // component tree, so both must stop here or closing this also closes the composer
      onClose={(event) => event.stopPropagation()}
      onCancel={(event) => event.stopPropagation()}
    >
      <DialogSheet.Header title={title} onClose={() => dialogRef.current?.close()} />

      {fields && (
        <>
          <DialogSheet.Body className={styles.schedule}>
            <p className={clsx(styles.schedule__summary, problem && styles['schedule__summary--problem'])} aria-live="polite">
              <span className={styles.schedule__when}>{problem ?? formatWillSend(unix)}</span>
              <span className={styles.schedule__zone}>{problem ? zoneName : `${formatFromNow(unix, now)} · ${zoneName}`}</span>
            </p>

            <div className={styles.schedule__picks} role="group" aria-label="Suggested times">
              {picks.map(({ id, label, date, isSoon }) => {
                const at = Math.floor(date.getTime() / 1000)
                return (
                  <button key={id} type="button" className={styles.pick} aria-pressed={unix === at} onClick={() => pick(fieldsFromDate(date))}>
                    <span className={styles.pick__label}>{label}</span>
                    <span className={styles.pick__time}>{(isSoon ? hourFormat : dayAndHourFormat).format(date)}</span>
                  </button>
                )
              })}
            </div>

            <div className={styles.schedule__fields}>
              <TextField
                label="Date"
                type="date"
                inputClassName={styles.schedule__input}
                value={fields.day}
                min={fieldsFromDate(new Date(now * 1000)).day}
                max={fieldsFromDate(new Date((now + SCHEDULE_MAX_AHEAD_S) * 1000)).day}
                onChange={(event) => pick({ day: event.target.value })}
                onClick={openPicker}
              />
              <TextField
                label="Time"
                type="time"
                inputClassName={styles.schedule__input}
                value={fields.time}
                onChange={(event) => pick({ time: event.target.value })}
                onClick={openPicker}
              />
            </div>

            {onOpenList && (
              <button type="button" className={styles.schedule__list} onClick={onOpenList}>
                <CalendarDotsIcon size={20} aria-hidden="true" />
                <span>Scheduled posts</span>
                <CaretRightIcon size={16} aria-hidden="true" />
              </button>
            )}
          </DialogSheet.Body>

          {/* Last, and the only colour in the window: nothing else here may look like the way forward */}
          <div className={styles.actions}>
            <button type="button" className={styles.actions__confirm} onClick={confirm} disabled={Boolean(problem)}>
              Confirm
            </button>
            {onClear && value && (
              <button type="button" className={styles.actions__clear} onClick={clear}>
                Remove schedule
              </button>
            )}
          </div>
        </>
      )}
    </DialogSheet>
  )
})

export default SchedulePostDialog
