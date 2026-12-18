'use client' // Error boundaries must be Client Components

import { useEffect } from 'react'
import { isStaleBuildError, reloadForNewBuild } from '@/lib/staleBuild'

export default function Error({ error, reset }) {
  const isStaleBuild = isStaleBuildError(error)

  useEffect(() => {
    // A chunk from a previous release is gone from the server; re-rendering can't bring it back
    if (isStaleBuild && reloadForNewBuild()) return
    // Log the error to an error reporting service
    console.error(error)
  }, [error, isStaleBuild])

  return (
    <div>
      <h2>{isStaleBuild ? 'Hup was updated' : 'Something went wrong!'}</h2>
      <button
        className="btn"
        onClick={
          // A stale build needs a full reload; anything else may recover by re-rendering the segment
          () => (isStaleBuild ? window.location.reload() : reset())
        }
      >
        {isStaleBuild ? 'Reload' : 'Try again'}
      </button>
    </div>
  )
}
