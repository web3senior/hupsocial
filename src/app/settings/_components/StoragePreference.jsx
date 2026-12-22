'use client'

import { useEffect, useState } from 'react'
import { setPostStoragePreference, usePostStoragePreference } from '@/hooks/usePostStoragePreference'
import styles from './StoragePreference.module.scss'

export default function StoragePreference() {
  const mode = usePostStoragePreference()
  const [available, setAvailable] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/post-storage', { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Unavailable')))
      .then((data) => setAvailable(data.hosted))
      .catch(() => { if (!controller.signal.aborted) setAvailable(false) })
    return () => controller.abort()
  }, [])

  return (
    <div className={styles.storage}>
      <header>
        <h4 className={styles.storage__title}>Post storage</h4>
        <p className={styles.storage__hint}>Choose where to store new posts and attachments from this browser. Existing files stay where they are.</p>
      </header>
      <fieldset className={styles.storage__options}>
        <legend className={styles.storage__legend}>Storage mode</legend>
        {[
          { value: 'ipfs', label: 'IPFS', description: 'Filebase pins your content on IPFS. Deleting a post unpins Hup’s copy, but other nodes may keep theirs.' },
          { value: 'hosted', label: 'Hup storage', description: 'Hup hosts your content outside IPFS and can remove its copy when you delete a post.' },
        ].map((option) => (
          <label className={styles.storage__option} key={option.value}>
            <input type="radio" name="post-storage" value={option.value} checked={mode === option.value}
              disabled={option.value === 'hosted' && available !== true}
              onChange={() => {
                try { setPostStoragePreference(option.value); setError('') }
                catch { setError('Your browser could not save this preference.') }
              }} />
            <span><strong>{option.label}</strong><span className={styles.storage__hint}>{option.description}</span></span>
          </label>
        ))}
      </fieldset>
      {available === false && <p className={styles.storage__hint}>Hup storage is currently unavailable.</p>}
      <p className={styles.storage__hint}>Both options publish a reference onchain. Public posts stay public, and copies may remain after deletion.</p>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
