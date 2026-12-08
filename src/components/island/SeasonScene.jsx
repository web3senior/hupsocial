'use client'

/**
 * @file components/island/SeasonScene.jsx
 * @description The season or holiday running on Hup Island, inside the 3D scene: it hands the
 * theme's snow and tint to season.js (DayNight and the materials ease into them), lets its weather
 * fall (Weather), places its set pieces (SCENE_PIECES) and greets each visitor once with its line.
 * The theme is the admin's (config/islandThemes.js, lib/islandThemes.js) and comes with the world,
 * or from a preview link (/islands?theme=<id>). Pieces worn rather than placed, such as Coco's
 * Santa hat, are drawn by their wearer (IslandDog).
 */

import { useEffect } from 'react'
import { useIslandTheme } from '@/hooks/useHupIsland'
import { toast } from '@/components/NextToast'
import { normalizeThemeConfig } from '@/config/islandThemes'
import { setSeason } from './season'
import Weather from './Weather'
import ChristmasTree from './ChristmasTree'

/** Set pieces placed on the island, by config/islandThemes.js PIECES id. A new piece goes here. */
const SCENE_PIECES = {
  christmasTree: ChristmasTree,
}

const GREETED_KEY = 'hup:island-greeted'
// The greeting waits for the island to come into view
const GREETING_DELAY_MS = 2500

export default function SeasonScene() {
  const theme = useIslandTheme()
  // As text, so a world refresh that brings the same theme back changes nothing
  const settings = theme ? JSON.stringify(theme.config) : ''
  const config = settings ? normalizeThemeConfig(JSON.parse(settings)) : null

  useEffect(() => {
    setSeason(settings ? JSON.parse(settings) : null)
    return () => setSeason(null)
  }, [settings])

  // Once per theme in this browser: its greeting, a moment after arriving
  const greeting = config?.greeting ?? ''
  const themeId = theme?.id ?? null
  useEffect(() => {
    if (!themeId || !greeting) return undefined
    try {
      if (window.localStorage.getItem(GREETED_KEY) === String(themeId)) return undefined
    } catch {}
    const timer = window.setTimeout(() => {
      toast(greeting, 'info')
      try {
        window.localStorage.setItem(GREETED_KEY, String(themeId))
      } catch {}
    }, GREETING_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [themeId, greeting])

  if (!config) return null
  return (
    <>
      {config.weather !== 'none' && config.weatherAmount > 0 && <Weather kind={config.weather} amount={config.weatherAmount} />}
      {config.pieces.map((id) => {
        const Piece = SCENE_PIECES[id]
        return Piece ? <Piece key={id} /> : null
      })}
    </>
  )
}
