import clsx from 'clsx'
import styles from './GlobeTier.module.scss'

const MODIFIER = {
  Common: 'tier--common',
  Uncommon: 'tier--uncommon',
  Rare: 'tier--rare',
  Epic: 'tier--epic',
  Legendary: 'tier--legendary',
}

/** The pill showing a globe's rarity tier, shared by the globe page, the odds sheet and the explorer. */
export default function GlobeTier({ tier, className }) {
  return <span className={clsx(styles.tier, styles[MODIFIER[tier]], className)}>{tier}</span>
}
