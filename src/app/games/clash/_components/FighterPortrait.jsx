import { useEffect, useRef } from 'react'
import { paintFighterPortrait } from '@/lib/clash/render'

export default function FighterPortrait({ fighter, className, mirrored = false }) {
  const ref = useRef(null)
  useEffect(() => {
    paintFighterPortrait(ref.current, fighter, mirrored)
  }, [fighter, mirrored])

  return <canvas ref={ref} width={480} height={440} className={className} aria-hidden="true" />
}
