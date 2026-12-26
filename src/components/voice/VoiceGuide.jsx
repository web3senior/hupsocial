'use client'

import Link from 'next/link'
import { VOICE_GUIDE, VOICE_NAME } from '@/config/voiceCommands'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import useStoredChoice from '@/hooks/useStoredChoice'
import { useVoiceStore } from '@/stores/useVoiceStore'
import styles from './VoiceGuide.module.scss'

const GAP = 12

/* The bottom left, beside the sidebar where there is one (Aside publishes its width) */
const leftCorner = () => {
  const sidebar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--aside-width')) || 0
  return { h: 'left', dx: sidebar + GAP, v: 'bottom', dy: GAP }
}

/**
 * What the voice assistant understands, inside its panel. Tapping an example does it.
 * @param {Object} props
 * @param {(text: string) => void} props.onTry
 * @param {Function} props.onLeave The full guide was opened, so the panel can go.
 */
export default function VoiceGuide({ onTry, onLeave }) {
  const position = useVoiceStore((state) => state.position)
  const setPosition = useVoiceStore((state) => state.setPosition)
  const [motion, setMotion] = useStoredChoice('voice-dots', ['moving', 'still'])
  const reducesMotion = useReducedMotion()

  return (
    <div className={styles.guide}>
      <p className={styles.guide__intro}>{VOICE_NAME} lets you use Hup by voice. Hold the dots and talk, or tap them and speak. Drag them anywhere.</p>

      {VOICE_GUIDE.map(({ title, asksHupi, commands }) => (
        <section key={title} className={styles.guide__group}>
          <h3 className={styles.guide__title}>
            {title}
            {asksHupi && <span className={styles.guide__note}> · sign in once</span>}
          </h3>
          <div className={styles.guide__examples}>
            {commands.map(({ say, does }) => (
              <button key={say} type="button" className={styles.guide__example} title={does} onClick={() => onTry(say)}>
                {say}
              </button>
            ))}
          </div>
        </section>
      ))}

      <footer className={styles.guide__footer}>
        <button type="button" className={styles.guide__link} onClick={() => setPosition(position ? null : leftCorner())}>
          {position ? 'Put the dots back' : 'Move the dots left'}
        </button>
        {!reducesMotion && (
          <button type="button" className={styles.guide__link} onClick={() => setMotion(motion === 'still' ? 'moving' : 'still')}>
            {motion === 'still' ? 'Play motion' : 'Pause motion'}
          </button>
        )}
        <Link href="/help#voice" className={styles.guide__link} onClick={onLeave}>
          Full guide
        </Link>
      </footer>
    </div>
  )
}
