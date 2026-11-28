'use client'

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, ShieldIcon } from '@phosphor-icons/react'
import { CLASH_SPECIALS } from '@/config/clash'
import { CLASH_KEYS } from '@/lib/clash/live'
import styles from './ControlPad.module.scss'

const HELD = new Set(['left', 'right', 'down', 'block'])

const MOVES = [
  { button: 'up', key: 'W', label: 'Jump', icon: ArrowUpIcon, area: 'up' },
  { button: 'left', key: 'A', label: 'Left', icon: ArrowLeftIcon, area: 'left' },
  { button: 'down', key: 'S', label: 'Crouch', icon: ArrowDownIcon, area: 'down' },
  { button: 'right', key: 'D', label: 'Right', icon: ArrowRightIcon, area: 'right' },
]

const ATTACKS = [
  { button: 'fp', key: 'J', label: 'Jab', low: 'Low jab' },
  { button: 'bp', key: 'I', label: 'Punch', low: 'Uppercut' },
  { button: 'fk', key: 'K', label: 'Kick', low: 'Low kick' },
  { button: 'bk', key: 'L', label: 'Round', low: 'Sweep' },
]

/**
 * The controls, one layout for every screen: a d-pad and block on the left, attacks on the right,
 * specials, super and finisher between. On touch it is the controller; with a keyboard each button
 * shows its key and lights up while that key is down, so the pad doubles as the key guide. With no
 * live `game` it is the same picture, just inert.
 */
export default function ControlPad({ game, specials = [] }) {
  const padRef = useRef(null)

  // Light the pressed key's button straight on the element: a re-render per key would be waste
  useEffect(() => {
    const light = (code, on) => {
      const button = CLASH_KEYS[code]
      const element = button && padRef.current?.querySelector(`[data-button="${button}"]`)
      if (element) element.toggleAttribute('data-on', on)
    }
    const down = (event) => light(event.code, true)
    const up = (event) => light(event.code, false)
    const clear = () => padRef.current?.querySelectorAll('[data-on]').forEach((element) => element.removeAttribute('data-on'))
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])

  const bind = (button) => ({
    'data-button': button,
    disabled: !game,
    // Out of the tab order: a focused button would swallow the fight keys (PlayClash ignores keys aimed at buttons)
    tabIndex: -1,
    onContextMenu: (event) => event.preventDefault(),
    ...(HELD.has(button)
      ? {
          // Pointer capture: a thumb sliding off a held button still releases it
          onPointerDown: (event) => {
            event.preventDefault()
            event.currentTarget.setPointerCapture?.(event.pointerId)
            game?.hold(button, true)
          },
          onPointerUp: () => game?.hold(button, false),
          onPointerCancel: () => game?.hold(button, false),
          onLostPointerCapture: () => game?.hold(button, false),
        }
      : {
          onPointerDown: (event) => {
            event.preventDefault()
            game?.press(button)
          },
        }),
  })

  const extras = [
    { button: 'special1', key: 'Q', label: CLASH_SPECIALS[specials[0]]?.name ?? 'Special 1', tone: 'special' },
    { button: 'special2', key: 'E', label: CLASH_SPECIALS[specials[1]]?.name ?? 'Special 2', tone: 'special' },
    { button: 'super', key: 'R', label: 'Super', hint: 'full energy', tone: 'super' },
    { button: 'finisher', key: 'F', label: 'Finisher', hint: 'on FINISH IT', tone: 'finisher' },
  ]

  return (
    <div ref={padRef} className={clsx(styles.pad, !game && styles['pad--idle'])} aria-label="Controls">
      <div className={styles.pad__move}>
        <div className={styles.dpad}>
          {MOVES.map(({ button, key, label, icon: Icon, area }) => (
            <button key={button} type="button" className={clsx(styles.button, styles['button--dpad'], styles[`dpad__${area}`])} aria-label={label} {...bind(button)}>
              <Icon size={20} weight="bold" aria-hidden="true" />
              <kbd className={styles.button__key}>{key}</kbd>
            </button>
          ))}
        </div>
        <button type="button" className={clsx(styles.button, styles['button--block'])} {...bind('block')}>
          <ShieldIcon size={16} weight="bold" aria-hidden="true" />
          <span>Block</span>
          <kbd className={styles.button__key}>Space</kbd>
        </button>
      </div>

      <div className={styles.pad__extras}>
        {extras.map(({ button, key, label, hint, tone }) => (
          <button key={button} type="button" className={clsx(styles.button, styles['button--extra'], styles[`button--${tone}`])} {...bind(button)}>
            <span className={styles.button__label}>{label}</span>
            {hint ? <small className={styles.button__hint}>{hint}</small> : null}
            <kbd className={styles.button__key}>{key}</kbd>
          </button>
        ))}
      </div>

      <div className={styles.pad__attack}>
        {ATTACKS.map(({ button, key, label, low }) => (
          <button key={button} type="button" className={clsx(styles.button, styles['button--attack'])} {...bind(button)}>
            <span className={styles.button__label}>{label}</span>
            <small className={styles.button__hint}>crouch: {low}</small>
            <kbd className={styles.button__key}>{key}</kbd>
          </button>
        ))}
        <button type="button" className={clsx(styles.button, styles['button--attack'], styles['button--throw'])} {...bind('throw')}>
          <span className={styles.button__label}>Throw</span>
          <small className={styles.button__hint}>beats block</small>
          <kbd className={styles.button__key}>H</kbd>
        </button>
      </div>

      <p className={styles.pad__tips}>
        <span>Double tap ← or → to run or back-step</span>
        <span>Crouch + block for a low block</span>
        <span>Jump + attack for a jump-in</span>
        <span className={styles['pad__tips--keys']}>P to pause</span>
      </p>
    </div>
  )
}
