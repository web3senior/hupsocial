'use client'

import { useRef } from 'react'
import { InfoIcon } from '@phosphor-icons/react'
import DialogSheet from '@/components/ui/DialogSheet'
import { SOCIAL_SCORE_WEIGHTS as W, followerPoints } from '@/config/points'
import { formatNumber } from './ranking'
import styles from './HowPointsAddUp.module.scss'

const TITLE = 'How points add up'

/* What each thing is worth, read from the weights the scoring uses (config/points.js), never typed
   here. Every action you take also earns `perAction`, so it is folded into those rows: the number
   shown is the whole of what one action adds. */
const GROUPS = [
  {
    title: 'What you do',
    rows: [
      ['Post', W.post + W.perAction],
      ['Tip sent', W.tipGiven + W.perAction],
      ['Agent launched', W.agent],
      ['Repost', W.repost + W.perAction],
      ['Comment', W.comment + W.perAction],
      ['Like sent', W.likeGiven + W.perAction],
    ],
    note: 'Only the agents you still have count.',
  },
  {
    title: 'What you get',
    rows: [
      ['Tip received', W.tipReceived],
      ['Like received', W.likeReceived],
      ['View', W.view],
      ['25 followers', followerPoints(25)],
      ['100 followers', followerPoints(100)],
    ],
    note: 'Followers count once they have posted or liked something, and each new one adds a little less.',
  },
]

/** An info button that opens what each action is worth. */
export default function HowPointsAddUp() {
  const dialogRef = useRef(null)

  return (
    <>
      <button type="button" className={styles.howPoints__trigger} aria-haspopup="dialog" aria-label={TITLE} title={TITLE} onClick={() => dialogRef.current?.open()}>
        <InfoIcon size={18} aria-hidden="true" />
      </button>

      <DialogSheet ref={dialogRef} lightDismiss aria-label={TITLE}>
        <DialogSheet.Header title={TITLE} description="Everything since you joined Hup counts toward your score." onClose={() => dialogRef.current?.close()} />
        <DialogSheet.Body className={styles.howPoints}>
          {GROUPS.map(({ title, rows, note }) => (
            <section key={title}>
              <h3 className={styles.howPoints__title}>{title}</h3>
              <ul className={styles.howPoints__rows}>
                {rows.map(([label, points]) => (
                  <li key={label}>
                    {label}
                    <span className={styles.howPoints__points}>+{formatNumber(points)}</span>
                  </li>
                ))}
              </ul>
              <p className={styles.howPoints__note}>{note}</p>
            </section>
          ))}
        </DialogSheet.Body>
      </DialogSheet>
    </>
  )
}
