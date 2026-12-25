'use client'

import clsx from 'clsx'
import { Spinner } from '@/components/Loading'
import styles from './AppButton.module.scss'

/**
 * App Button
 * The pill every action on an app wears, as a button or, with `href`, a link out.
 * @param {'plain'|'primary'|'danger'} [props.tone='plain']
 * @param {boolean} [props.isBusy] Shows the spinner in place of the icon.
 * @param {React.ElementType} [props.icon] A Phosphor icon component.
 */
export default function AppButton({ tone = 'plain', isBusy = false, icon: Icon, href, className, children, ...rest }) {
  const content = (
    <>
      {isBusy ? <Spinner size={15} color="currentColor" /> : Icon && <Icon size={15} weight="bold" aria-hidden="true" />}
      {children}
    </>
  )
  const shared = { className: clsx(styles.button, styles[`button--${tone}`], className), ...rest }

  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" {...shared}>
      {content}
    </a>
  ) : (
    <button type="button" {...shared}>
      {content}
    </button>
  )
}
