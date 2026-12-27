import clsx from 'clsx'
import { ACHIEVEMENT_ICONS, DEFAULT_ACHIEVEMENT_ICON } from './achievementIcons'
import styles from './AchievementEmblem.module.scss'

// Below this a badge stands beside a name, where more colour and a bigger icon keep it readable
const SMALL_BELOW = 24
// From this size up there is room for the streak of light and the glow
const LARGE_FROM = 40

/**
 * How high the colour stands in a badge that is filled by `share`. A hexagon is narrow at its ends,
 * so a height equal to the share would make the first steps look like next to nothing.
 */
const fillHeight = (share) => {
  const nearEnd = Math.min(share, 1 - share)
  // Each point holds a sixth of the area in a quarter of the height
  const height = nearEnd < 1 / 6 ? Math.sqrt((nearEnd * 3) / 8) : 1 / 4 + ((nearEnd - 1 / 6) * 3) / 4
  return share > 0.5 ? 1 - height : height
}

/**
 * Achievement Emblem
 * An achievement's badge: a hexagon of glass in its rarity's colour with its icon on it. The one
 * drawing of an achievement every surface uses — the standings, profiles, the mark beside a name,
 * /achievements and the details dialog — so it looks the same wherever it appears.
 *
 * A badge the viewer has not earned is empty glass, which fills with colour as they get closer.
 * Hovered, or inside a hovered button or link, a large one has a light cross it once.
 *
 * @param {Object} props
 * @param {Object} props.item A live catalog entry (useAchievementCatalog), for icon and rarity, plus
 *   an optional `color` that replaces the rarity colour for that one achievement.
 * @param {number} [props.size=96] Rendered width in px.
 * @param {boolean} [props.locked=false] Not earned by the viewer.
 * @param {number} [props.progress=0] 0 to 1: how much of a locked badge is filled.
 * @param {boolean} [props.ring=false] A thin gap around it in the colour behind (`--emblem-gap`,
 *   the page surface by default), for badges that overlap.
 * @param {string} [props.label] Accessible name and tooltip; without one the badge is decorative.
 * @param {string} [props.className]
 * @param {Object} [props.style]
 */
export default function AchievementEmblem({ item, size = 96, locked = false, progress = 0, ring = false, label, className, style }) {
  const Icon = ACHIEVEMENT_ICONS[item.icon] ?? DEFAULT_ACHIEVEMENT_ICON
  const large = size >= LARGE_FROM

  return (
    <span
      className={clsx(
        styles.emblem,
        styles[`emblem--${item.rarity}`],
        size < SMALL_BELOW && styles['emblem--small'],
        large && styles['emblem--large'],
        large && !locked && styles['emblem--lit'],
        ring && styles['emblem--ring'],
        locked && styles['emblem--locked'],
        className,
      )}
      style={{
        '--achievement-emblem-size': `${size}px`,
        ...(item.color && { '--achievement-color': item.color }),
        ...(locked && { '--emblem-fill': fillHeight(progress) }),
        ...style,
      }}
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}
    >
      <span className={styles.emblem__glass}>
        <Icon className={styles.emblem__icon} weight="fill" aria-hidden="true" />
      </span>
    </span>
  )
}
