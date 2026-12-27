'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

/**
 * Closes a window once a link in it has led to another page. MusicHost shows these windows on whatever page
 * they were asked for, so they would stay in front of the new one.
 * @param {() => void} close
 */
export default function useCloseOnLeave(close) {
  const path = usePathname()
  const openedOn = useRef(path)
  useEffect(() => {
    if (path !== openedOn.current) close()
  })
}
