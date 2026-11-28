'use client'

import { CaretRightIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { SKILL_CATEGORIES, SKILL_CHAINS, formatSkillPrice } from '@/config/skills'
import { getChainIconUrl } from '@/lib/chains'
import SkillBot from './SkillBot'
import styles from './SkillCard.module.scss'

const MAX_CHAIN_ICONS = 7
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/**
 * One skill in the catalog: its bot, what it does, what it costs and where it works.
 * @param {{skill: object, calls24h: number, activity: number, onOpen: () => void}} props
 */
export default function SkillCard({ skill, calls24h, activity, onOpen }) {
  const prices = skill.endpoints.map((endpoint) => endpoint.priceUsd)
  const lowest = Math.min(...prices)
  const priceLabel = lowest > 0 ? `${prices.length > 1 ? 'from ' : ''}${formatSkillPrice(lowest)} / call` : formatSkillPrice(0)
  const shown = skill.chains.slice(0, MAX_CHAIN_ICONS)

  return (
    <li className={styles.card}>
      <button type="button" className={styles.card__button} onClick={onOpen} aria-label={`${skill.name}: ${skill.tagline}`}>
        <span className={styles.card__media} style={{ '--skill-hue': SKILL_CATEGORIES[skill.category]?.hue }}>
          <SkillBot category={skill.category} activity={activity} size={132} className={styles.card__bot} background={false} />
          <span className={clsx(styles.card__price, lowest === 0 && styles['card__price--free'])}>{priceLabel}</span>
        </span>
        <span className={styles.card__body}>
          <span className={styles.card__category}>{SKILL_CATEGORIES[skill.category]?.label}</span>
          <strong className={styles.card__name}>{skill.name}</strong>
          <span className={styles.card__tagline}>{skill.tagline}</span>
          <span className={styles.card__footer}>
            <span className={styles.card__chains} aria-label={`${skill.chains.length} chains`}>
              {shown.map((chain) => {
                const icon = getChainIconUrl(chain.id)
                return icon ? <img key={chain.id} src={icon} alt="" title={SKILL_CHAINS[chain.id]} width={18} height={18} loading="lazy" /> : null
              })}
              {skill.chains.length > shown.length && <small>+{skill.chains.length - shown.length}</small>}
            </span>
            <span className={styles.card__calls}>
              {calls24h > 0 ? `${compact.format(calls24h)} today` : 'New'}
              <CaretRightIcon size={12} aria-hidden="true" />
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}
