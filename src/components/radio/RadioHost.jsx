'use client'

import RadioEngine from './RadioEngine'

/**
 * Hup Radio's app-wide audio, mounted once in ClientLayout so the broadcast keeps playing across
 * navigation. The player you see away from /radio is RadioDock, on top of Aside's "+" button.
 */
export default function RadioHost() {
  return <RadioEngine />
}
