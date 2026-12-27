'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { Spinner } from '@/components/Loading'
import styles from './MusicButton.module.scss'

/**
 * A button of the music pages, or a link that looks like one.
 * @param {Object} props
 * @param {string} [props.href]
 * @param {React.ElementType} [props.Icon]
 * @param {boolean} [props.strong] The one that matters most on its page.
 * @param {boolean} [props.danger]
 * @param {boolean} [props.busy] Its work is under way.
 * @param {string} [props.className]
 */
export default function MusicButton({ href, Icon, strong = false, danger = false, busy = false, className, onClick, children, ...rest }) {
  const Tag = href ? Link : 'button'
  return (
    <Tag
      className={clsx(styles.button, strong && styles['button--strong'], danger && styles['button--danger'], className)}
      {...(href ? { href } : { type: 'button', 'aria-disabled': busy || undefined })}
      {...rest}
      // Not disabled while it works: a button that goes away under the finger loses the keyboard's place
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {busy ? <Spinner size={18} /> : Icon && <Icon size={18} weight="bold" aria-hidden="true" />}
      {children}
    </Tag>
  )
}
