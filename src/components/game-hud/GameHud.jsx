'use client'

/**
 * @file components/game-hud/GameHud.jsx
 * @description Hup's game HUD kit: smoked glass cards, pip meters, progress bars, round icon
 * buttons and a dock. Shared by Hup Island and, later, Hup City. These only draw; where each piece
 * sits on screen is the world's own layout.
 */

import clsx from 'clsx'
import styles from './GameHud.module.scss'

/**
 * A glass card. As a button it's a control (a popover trigger can pass it a ref).
 * @param {{ as?: 'div'|'button'|'section', className?: string, children: React.ReactNode }} props
 */
export function HudCard({ as: Tag = 'div', className, children, ...rest }) {
  const button = Tag === 'button'
  return (
    <Tag type={button ? 'button' : undefined} className={clsx(styles.card, button && styles['card--button'], className)} {...rest}>
      {children}
    </Tag>
  )
}

/**
 * A row of pips filled in proportion to `value` out of `max`; red once it falls under `low`.
 * @param {{ value: number, max: number, count?: number, tone?: 'water'|'food'|'gold', low?: number, label: string }} props
 */
export function HudPips({ value, max, count = 5, tone = 'water', low = 0, label }) {
  const share = Math.max(0, Math.min(1, value / max))
  // Anything above empty shows at least one pip, so "almost out" never reads as "none"
  const filled = value > 0 ? Math.max(1, Math.round(share * count)) : 0
  return (
    <span className={clsx(styles.pips, styles[`pips--${tone}`], value < low && styles['pips--low'])} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={clsx(styles.pips__pip, i < filled && styles['pips__pip--on'])} />
      ))}
    </span>
  )
}

/**
 * A thin progress bar.
 * @param {{ value: number, max: number, tone?: 'teal'|'gold'|'water'|'food', label: string, className?: string }} props
 */
export function HudBar({ value, max, tone = 'teal', label, className }) {
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    <span className={clsx(styles.bar, styles[`bar--${tone}`], className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span className={styles.bar__fill} style={{ '--share': share }} />
    </span>
  )
}

/**
 * A round glass button with an icon, its label as its name and tooltip, and an optional badge.
 * @param {{ label: string, badge?: React.ReactNode, className?: string, children: React.ReactNode }} props
 */
export function HudIconButton({ label, badge, className, children, ...rest }) {
  return (
    <button type="button" className={clsx(styles.icon, className)} aria-label={label} title={label} {...rest}>
      {children}
      {badge != null && badge !== '' && <span className={styles.icon__badge}>{badge}</span>}
    </button>
  )
}

/**
 * The dock: the world's main places to go, as icon tiles with short labels. With `fit` it drops its
 * labels on mid-size windows and stands up as a rail of icons on phones and touch screens.
 * @param {{ label: string, fit?: boolean, className?: string, children: React.ReactNode }} props
 */
export function HudDock({ label, fit = false, className, children }) {
  return (
    <nav className={clsx(styles.dock, fit && styles['dock--fit'], className)} aria-label={label}>
      {children}
    </nav>
  )
}

/**
 * One tile of the dock.
 * @param {{ icon: React.ComponentType<any>, label: string, onClick: () => void, pressed?: boolean, disabled?: boolean, badge?: number }} props
 * `badge` is a count waiting behind the tile (new messages, say), shown on its corner when above 0.
 */
export function HudDockItem({ icon: Icon, label, onClick, pressed, disabled, badge = 0 }) {
  const count = badge > 0 ? new Intl.NumberFormat(undefined, { notation: 'compact' }).format(badge) : null
  return (
    <button
      type="button"
      className={clsx(styles.dock__item, pressed && styles['dock__item--on'])}
      onClick={onClick}
      aria-pressed={pressed}
      disabled={disabled}
      title={count ? `${label} (${count} new)` : label}
    >
      <span className={styles.dock__icon}>
        <Icon size={22} weight="duotone" aria-hidden="true" />
        {count && <span className={styles.dock__badge} aria-hidden="true">{count}</span>}
      </span>
      <span className={styles.dock__label}>{label}</span>
    </button>
  )
}
