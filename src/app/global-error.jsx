'use client' // Error boundaries must be Client Components

import { useEffect } from 'react'
import { isStaleBuildError, reloadForNewBuild } from '@/lib/staleBuild'
import styles from './GlobalError.module.scss'

/**
 * Last-resort boundary for errors in the root layout itself. It replaces that layout, so it
 * renders its own <html> and <body>.
 */
export default function GlobalError({ error }) {
  const isStaleBuild = isStaleBuildError(error)

  useEffect(() => {
    if (isStaleBuild && reloadForNewBuild()) return
    console.error(error)
  }, [error, isStaleBuild])

  return (
    <html lang="en">
      <body className={styles['global-error']}>
        <h2 className={styles['global-error__title']}>{isStaleBuild ? 'Hup was updated' : 'Something went wrong'}</h2>
        {/* A full reload, not reset(): the root layout's state is gone either way */}
        <button type="button" className={styles['global-error__button']} onClick={() => window.location.reload()}>
          Reload
        </button>
      </body>
    </html>
  )
}
