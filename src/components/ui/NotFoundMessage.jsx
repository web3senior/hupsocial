import Link from 'next/link'
import clsx from 'clsx'
import styles from './NotFoundMessage.module.scss'

/**
 * What a page says when there is nothing at its address, with the ways out. Shared by the app's 404
 * and a post that is gone, so both look the same.
 *
 * @param {Object} props
 * @param {string} props.title
 * @param {React.ReactNode} [props.children] One line under the title: why, and what to do.
 * @param {string} [props.code] Drawn large above the title.
 * @param {'h1'|'h2'} [props.as='h1'] h2 on a page that already has its own title.
 */
export default function NotFoundMessage({ title, children, code, as: Title = 'h1' }) {
  return (
    // A status, so it is read out when it takes the place of something already on screen
    <div className={styles['not-found']} role="status">
      {code && <p className={styles['not-found__code']}>{code}</p>}

      <Title className={styles['not-found__title']}>{title}</Title>

      {children && <p className={styles['not-found__message']}>{children}</p>}

      <div className={styles['not-found__actions']}>
        <Link href="/" className={clsx(styles['not-found__action'], styles['not-found__action--primary'])}>
          Back to feed
        </Link>
        <Link href="/search" className={styles['not-found__action']}>
          Search
        </Link>
      </div>
    </div>
  )
}
