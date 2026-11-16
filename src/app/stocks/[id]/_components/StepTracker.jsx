import clsx from 'clsx'
import { CheckIcon } from '@phosphor-icons/react'
import styles from './StepTracker.module.scss'

const STEPS = [
  { id: 'brief', label: 'Brief', hint: 'What you’re into and your limits' },
  { id: 'proposal', label: 'Proposal', hint: 'Sourced picks, held to your limits' },
  { id: 'approve', label: 'Approve', hint: 'Set an amount, sign the trades' },
  { id: 'rebalance', label: 'Rebalance', hint: 'The agent watches drift, you approve' },
]

/**
 * Where a basket is in its life: brief → proposal → approval → rebalancing. A basket is always
 * past its brief; a proposal waits for approval; a live basket that holds no stock yet is still
 * being approved; one that holds stock is in the rebalancing loop for good.
 */
export const basketStep = (basket, position) => {
  if (basket.status !== 'active') return 'proposal'
  return position && position.totalUsd > position.cashUsd + 0.01 ? 'rebalance' : 'approve'
}

export default function StepTracker({ current }) {
  const at = STEPS.findIndex((step) => step.id === current)

  return (
    <ol className={styles.steps} aria-label="Basket progress">
      {STEPS.map((step, index) => {
        const done = index < at
        const active = index === at
        return (
          <li
            key={step.id}
            className={clsx(styles.steps__item, done && styles['steps__item--done'], active && styles['steps__item--active'])}
            aria-current={active ? 'step' : undefined}
          >
            <span className={styles.steps__dot} aria-hidden="true">
              {done ? <CheckIcon size={12} weight="bold" /> : index + 1}
            </span>
            <span className={styles.steps__text}>
              <strong className={styles.steps__label}>{step.label}</strong>
              <span className={styles.steps__hint}>{step.hint}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
