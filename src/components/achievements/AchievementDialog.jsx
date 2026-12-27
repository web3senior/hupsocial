'use client'

import { forwardRef } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import DialogSheet from '@/components/ui/DialogSheet'
import ProgressBar from '@/components/ui/ProgressBar'
import { Spinner } from '@/components/Loading'
import { RARITY_LABELS } from '@/config/achievements'
import AchievementEmblem from './AchievementEmblem'
import { awardText, holdersShareText, progressShare, stepText } from './achievementWords'
import styles from './AchievementDialog.module.scss'

/**
 * Achievement Dialog
 * Everything about one achievement: what it is for, who has it, and either when it was earned or how
 * far along the viewer is. Its owner can put it beside their name.
 *
 * @param {Object} props
 * @param {Object|null} props.item The catalog entry on show.
 * @param {{id: string, awardedAt?: number}|null} [props.award] When it was earned.
 * @param {boolean} [props.locked=false] The viewer does not have it.
 * @param {Array<{unit: string, value: number, target: number}>} [props.steps] The viewer's progress.
 * @param {{holders: Object<string, number>, totalWallets: number}} [props.stats]
 * @param {React.ReactNode} [props.note] A sentence under the description, e.g. why it can no longer
 *   be earned.
 * @param {{href: string, label: string}} [props.action] Where to go to earn it.
 * @param {{id: string}|null} [props.featured] The one beside the owner's name now.
 * @param {Object} [props.featuring] useFeatureAchievement's result, when the viewer owns these.
 */
const AchievementDialog = forwardRef(function AchievementDialog(
  { item, award = null, locked = false, steps = [], stats, note, action, featured = null, featuring, onClose, ...rest },
  ref,
) {
  const close = () => ref.current?.close()
  const busy = Boolean(featuring?.busy)
  const isFeatured = Boolean(award && featured?.id === award.id)

  return (
    <DialogSheet
      ref={ref}
      lightDismiss={!busy}
      swipeDismiss={!busy}
      aria-label={item?.name ?? 'Achievement'}
      // It can open inside another dialog, whose own close handler must not hear this one
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
      onCancel={(event) => {
        event.stopPropagation()
        if (busy) event.preventDefault()
      }}
      {...rest}
    >
      {item && (
        <>
          <DialogSheet.Header title={item.name} description={RARITY_LABELS[item.rarity]} onClose={busy ? undefined : close} closeLabel="Close achievement details" />

          <DialogSheet.Body className={styles.achievement}>
            <AchievementEmblem item={item} size={112} locked={locked} progress={progressShare(steps)} className={styles.achievement__emblem} />

            <p className={styles.achievement__text}>{item.description}</p>
            {note && <p className={styles.achievement__note}>{note}</p>}

            {locked && steps.length > 0 && (
              <ul className={styles.achievement__steps}>
                {steps.map((step) => (
                  <li key={step.unit}>
                    <span>{stepText(step)}</span>
                    <ProgressBar value={step.value} max={step.target} color="var(--text)" gradient={false} height={4} decorative />
                  </li>
                ))}
              </ul>
            )}

            <dl className={styles.achievement__facts}>
              {award && (
                <div>
                  <dt>Earned</dt>
                  <dd>{awardText(award)}</dd>
                </div>
              )}
              {stats && (
                <div>
                  <dt>Holders</dt>
                  <dd>{holdersShareText(stats.holders[item.id] ?? 0, stats.totalWallets)}</dd>
                </div>
              )}
            </dl>

            {featuring?.error && (
              <p className={styles.achievement__error} role="alert">
                {featuring.error}
              </p>
            )}

            {featuring?.canFeature && award && (
              <button
                type="button"
                className={clsx(styles.achievement__button, isFeatured && styles['achievement__button--quiet'])}
                // Not `disabled`, which would drop the keyboard's place; the hook ignores a second press
                aria-disabled={busy || undefined}
                onClick={() => featuring.feature(isFeatured ? null : award)}
              >
                {busy && <Spinner size={16} color="currentColor" />}
                {isFeatured ? 'Remove from beside my name' : 'Show beside my name'}
              </button>
            )}

            {locked && action && (
              <Link href={action.href} className={styles.achievement__button} onClick={close}>
                {action.label}
              </Link>
            )}
          </DialogSheet.Body>
        </>
      )}
    </DialogSheet>
  )
})

export default AchievementDialog
