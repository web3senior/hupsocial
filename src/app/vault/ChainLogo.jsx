import { CHAIN_ICONS } from '@/config/chainIcons'
import styles from './ChainLogo.module.scss'

export default function ChainLogo({ chainId, size = 24 }) {
  const icon = CHAIN_ICONS[chainId]
  return icon
    // Local SVG data keeps gradient and clip-path IDs isolated between logos.
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`data:image/svg+xml,${encodeURIComponent(icon)}`} width={size} height={size} alt="" draggable={false} />
    : <span className={styles.fallback} style={{ width: size, height: size }} aria-hidden="true">◈</span>
}
