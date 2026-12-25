'use client'

import { Spinner } from '@/components/Loading'
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { useAppsDirectory } from '@/hooks/useApps'
import AppIcon from './apps/AppIcon'
import NativeDialog from './ui/NativeDialog'
import styles from './AttachMiniAppDialog.module.scss'

/**
 * Picker for attaching a listed mini app to a post.
 *
 * Only apps a reviewer has approved are offered. The composer stores a thin reference
 * ({ appId }, the listing's id) rather than a URL, matching how nftListing and predictMarket
 * work — so a later revocation takes effect everywhere at once instead of being frozen into
 * every post that ever embedded the app.
 */
const AttachMiniAppDialog = forwardRef(function AttachMiniAppDialog({ onAttached }, ref) {
  const dialogRef = useRef(null)
  const [query, setQuery] = useState('')

  useImperativeHandle(ref, () => ({
    open: () => dialogRef.current?.open(),
    close: () => dialogRef.current?.close(),
  }))

  const { apps, error, isLoading } = useAppsDirectory()

  const embeddableApps = useMemo(() => {
    const search = query.trim().toLowerCase()
    return apps
      .filter((app) => app.embeddable)
      .filter((app) => !search || [app.name, app.description, app.category.name, ...app.tags].join(' ').toLowerCase().includes(search))
  }, [apps, query])

  const attach = (app) => {
    onAttached?.({ appId: app.id })
    dialogRef.current?.close()
  }

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.attachDialog}
      aria-label="Attach a mini app"
      lightDismiss
      onClick={(e) => e.stopPropagation()}
      onClose={(e) => e.stopPropagation()}
      onCancel={(e) => e.stopPropagation()}
    >
      <div className={styles.attachDialog__body}>
        <header className={styles.attachDialog__header}>
          <h3>Add a mini app</h3>
          <button type="button" onClick={() => dialogRef.current?.close()} aria-label="Close" className={styles.attachDialog__close}>
            <XIcon size={18} />
          </button>
        </header>

        <label className={styles.attachDialog__search}>
          <MagnifyingGlassIcon size={16} aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps" aria-label="Search mini apps" />
        </label>

        {error ? (
          <p className={styles.attachDialog__state}>{error.message}</p>
        ) : isLoading ? (
          <p className={styles.attachDialog__state}><Spinner size={16} color="currentColor" /> Loading apps...</p>
        ) : embeddableApps.length === 0 ? (
          <p className={styles.attachDialog__state}>
            {query ? `No mini apps match "${query}".` : 'No apps are approved for embedding yet. Apps are reviewed before they can run inside posts.'}
          </p>
        ) : (
          <ul className={styles.attachDialog__list}>
            {embeddableApps.map((app) => (
              <li key={app.id}>
                <button type="button" className={styles.attachDialog__item} onClick={() => attach(app)}>
                  <AppIcon name={app.name} logo={app.logo} size={32} />
                  <span className={styles.attachDialog__meta}>
                    <strong>{app.name}</strong>
                    <small>{app.description || app.category?.name}</small>
                  </span>
                  <span className={styles.attachDialog__network}>{app.network.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </NativeDialog>
  )
})

export default AttachMiniAppDialog
