'use client'

import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Morph } from 'cube-motion/react'
import { NETWORK_SHOWCASE } from '@/config/launchpadChains'
import styles from './SameAddress.module.scss'

// Illustrative: every coin's own address is the same on each of its chains (CREATE3)
const EXAMPLE_ADDRESS = '0x0f4…1fea'
const STEP_MS = 2400

/**
 * The hero's one picture: an address, the chains it lives on, and the chain name in "Same address
 * on …" morphing through them while that chain's icon lights up.
 */
export default function SameAddress() {
  const [step, setStep] = useState(0)
  const count = NETWORK_SHOWCASE.length

  useEffect(() => {
    const timer = setInterval(() => setStep((value) => value + 1), STEP_MS)
    return () => clearInterval(timer)
  }, [])

  // Two faces take turns: the hidden one already holds the next name, so the morph lands on it
  const name = (index) => NETWORK_SHOWCASE[index % count].name
  const off = name(step % 2 === 0 ? step : step + 1)
  const on = name(step % 2 === 1 ? step : step + 1)
  const current = step % count

  return (
    <figure className={styles.address}>
      <code className={styles.address__value} aria-label="Example contract address">
        {EXAMPLE_ADDRESS}
      </code>

      <ul className={styles.address__chains} aria-label="Launch chains">
        {NETWORK_SHOWCASE.map((network, index) => (
          <li key={network.key} className={clsx(styles.address__chain, index === current && styles['address__chain--current'])}>
            <img src={network.iconUrl} alt={network.name} title={network.name} width={22} height={22} />
          </li>
        ))}
      </ul>

      <figcaption className={styles.address__caption}>
        Same address on <Morph active={step % 2 === 1} off={off} on={on} className={styles.address__name} />
      </figcaption>
    </figure>
  )
}
