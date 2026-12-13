import Image from 'next/image'
import clsx from 'clsx'
import logo from '@/../public/logo.svg'
import { wordmarkFont } from '@/lib/wordmarkFont'
import styles from './SplashScreen.module.scss'

// Purely a boot curtain: it fades itself out in CSS and never intercepts input, so the shell
// behind it is reachable on schedule whether or not hydration has landed.
export default function SplashScreen() {
  return (
    <div
      className={styles.splash}
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      <Image
        src={logo}
        alt="Hup"
        priority
        className={styles.splash__logo}
        width={44}
        height={68}
      />

      <footer className={styles.splash__footer}>
        <span className={styles.splash__from}>from</span>
        <span className={clsx(styles.splash__brand, wordmarkFont.className)}>Hup Labs</span>
      </footer>
    </div>
  )
}
