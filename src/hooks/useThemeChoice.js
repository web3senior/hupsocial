'use client'

import { useCallback, useEffect } from 'react'
import { useTheme } from 'next-themes'
import { CLOCK_FLAG_KEY, CLOCK_FLAG_VALUES, CLOCK_THEME, msUntilSwitch, themeAt } from '@/lib/dayNightTheme'
import useStoredChoice from './useStoredChoice'

/**
 * The reader's theme choice. Set the theme through this rather than next-themes' own setTheme,
 * which would leave the clock running and have it undo the choice at the next switch.
 * @returns {{choice: string|undefined, choose: (id: 'system'|'light'|'dark'|'clock') => void}}
 */
export default function useThemeChoice() {
  const { theme, setTheme } = useTheme()
  const [clock, setClock] = useStoredChoice(CLOCK_FLAG_KEY, CLOCK_FLAG_VALUES)

  const choose = useCallback((id) => {
    const followsClock = id === CLOCK_THEME
    setClock(followsClock ? 'on' : 'off')
    setTheme(followsClock ? themeAt() : id)
  }, [setClock, setTheme])

  return { choice: clock === 'on' ? CLOCK_THEME : theme, choose }
}

/** Keeps an open page on the clock's theme. Mounted once, inside the theme provider. */
export function useThemeClock() {
  const { setTheme } = useTheme()
  const [clock] = useStoredChoice(CLOCK_FLAG_KEY, CLOCK_FLAG_VALUES)

  useEffect(() => {
    if (clock !== 'on') return undefined

    let timer
    const follow = () => {
      clearTimeout(timer)
      setTheme(themeAt())
      timer = setTimeout(follow, msUntilSwitch())
    }
    // Timers stop while a device sleeps, so the hour is read again when the page comes back
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') follow()
    }

    follow()
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [clock, setTheme])
}
