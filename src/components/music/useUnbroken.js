import { useState } from 'react'

/**
 * A picture that cannot be loaded leaves a broken mark in its place. Here the place is told, so that it
 * can show something else.
 * @param {string | null | undefined} url
 * @returns {Object | null} What the `<img>` needs, or null when there is nothing to show.
 */
export function useUnbroken(url) {
  const [broken, setBroken] = useState(null)
  if (!url || broken === url) return null
  const giveUp = () => setBroken(url)
  return {
    src: url,
    onError: giveUp,
    // A picture that failed before React took over the page told nobody
    ref: (image) => {
      if (image?.complete && !image.naturalWidth) giveUp()
    },
  }
}
