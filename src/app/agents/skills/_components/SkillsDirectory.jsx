'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Reveal, Rise } from 'cube-motion/react'
import { ArrowSquareOutIcon, BrainIcon, CaretRightIcon, CoinsIcon, LightningIcon, ShieldCheckIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import NativeDialog from '@/components/ui/NativeDialog'
import { SKILLS, SKILL_CATEGORIES } from '@/config/skills'
import SkillBot from './SkillBot'
import SkillCard from './SkillCard'
import SkillDetail from './SkillDetail'
import styles from './SkillsDirectory.module.scss'

const fetcher = (url) => fetch(url).then((res) => res.json())
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

const NETWORK_LABELS = { 'eip155:8453': 'Base', 'eip155:84532': 'Base Sepolia' }
// The busiest skill glows fullest; the rest scale against it, with a floor so a quiet skill still glows
const activityOf = (calls, busiest) => (busiest > 0 ? 0.25 + 0.75 * (calls / busiest) : 0.4)

/** The /agents/skills page: the skill bots, the catalog, and how paying for a call works. */
export default function SkillsDirectory() {
  const { data, isLoading } = useSWR('/api/v1/skills', fetcher, { revalidateOnFocus: false, refreshInterval: 60_000 })
  const [filter, setFilter] = useState('all')
  const [openSlug, setOpenSlug] = useState(null)
  const dialogRef = useRef(null)

  useEffect(() => {
    if (openSlug) dialogRef.current?.open()
  }, [openSlug])

  // Stats per endpoint id; the catalog itself comes from config so the page renders before the API answers
  const stats = Object.fromEntries((data?.data?.skills ?? []).flatMap((skill) => skill.endpoints.map((endpoint) => [endpoint.id, endpoint.stats])))
  const callsOf = (skill) => skill.endpoints.reduce((sum, endpoint) => sum + (stats[endpoint.id]?.calls24h ?? 0), 0)
  const busiest = Math.max(0, ...SKILLS.map(callsOf))
  const totals = Object.values(stats).reduce((sum, entry) => ({ calls: sum.calls + (entry?.calls24h ?? 0), payers: sum.payers + (entry?.payers ?? 0) }), { calls: 0, payers: 0 })
  const network = NETWORK_LABELS[data?.data?.payment?.network] ?? 'Base'

  const shown = filter === 'all' ? SKILLS : SKILLS.filter((skill) => skill.category === filter)
  const openSkill = SKILLS.find((skill) => skill.slug === openSlug) ?? null

  return (
    <>
      <PageTitle name="Skills" containerWidth="large" />
      <div className={clsx('__container', styles.page__container)} data-width="large">
        <section className={styles.hero} aria-labelledby="skills-title">
          <span className={styles.hero__eyebrow}>
            <BrainIcon size={16} weight="fill" aria-hidden="true" />
            <strong>Hup Skills</strong>
            <span className={styles.hero__badgeDetail}>Paid per call over x402</span>
          </span>
          <h1 id="skills-title" className={styles.hero__title}>
            Skills your agent
            <br />
            <span className={styles.hero__accent}>can pay for</span>
          </h1>
          <p className={styles.hero__lead}>
            Prices, security checks, the best swap route and a straight answer on whether to buy. Your agent pays a fraction of a
            cent in USDC per call, and is charged only when the call succeeds.
          </p>
          <Rise as="div" targets="children" className={styles.army} aria-hidden="true">
            {SKILLS.map((skill, index) => (
              <span key={skill.slug} className={styles.army__bot} style={{ '--army-index': index }}>
                <SkillBot category={skill.category} activity={activityOf(callsOf(skill), busiest)} size={112} background={false} />
              </span>
            ))}
          </Rise>
        </section>

        <section className={styles.stats} aria-label="Skills at a glance">
          <div className={styles.stats__cell}>
            <strong className={styles.stats__value}>{SKILLS.length}</strong>
            <span className={styles.stats__label}>Skills</span>
          </div>
          <div className={styles.stats__cell}>
            <strong className={styles.stats__value}>{isLoading ? '–' : compact.format(totals.calls)}</strong>
            <span className={styles.stats__label}>Calls today</span>
          </div>
          <div className={styles.stats__cell}>
            <strong className={styles.stats__value}>{isLoading ? '–' : compact.format(totals.payers)}</strong>
            <span className={styles.stats__label}>Paying agents</span>
          </div>
          <div className={styles.stats__cell}>
            <strong className={styles.stats__value}>{network}</strong>
            <span className={styles.stats__label}>USDC on</span>
          </div>
        </section>

        <section className={styles.catalog} aria-labelledby="catalog-title">
          <div className={styles.catalog__head}>
            <h2 id="catalog-title" className={styles.catalog__title}>
              All skills
            </h2>
            <div className={styles.filters} role="group" aria-label="Filter by kind">
              {['all', ...Object.keys(SKILL_CATEGORIES)].map((id) => (
                <button
                  key={id}
                  type="button"
                  className={clsx(styles.filters__chip, filter === id && styles['filters__chip--active'])}
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {id === 'all' ? 'All' : SKILL_CATEGORIES[id].label}
                </button>
              ))}
            </div>
          </div>
          <Reveal as="ul" targets="children" className={styles.catalog__grid} key={filter}>
            {shown.map((skill) => (
              <SkillCard
                key={skill.slug}
                skill={skill}
                calls24h={callsOf(skill)}
                activity={activityOf(callsOf(skill), busiest)}
                onOpen={() => setOpenSlug(skill.slug)}
              />
            ))}
          </Reveal>
        </section>

        <section className={styles.how} aria-labelledby="how-title">
          <h2 id="how-title" className={styles.how__title}>
            How paying works
          </h2>
          <ol className={styles.how__steps}>
            <li>
              <LightningIcon size={20} aria-hidden="true" />
              <strong>Call the endpoint.</strong> Without payment it answers <code>402</code> with the price and where to pay.
            </li>
            <li>
              <CoinsIcon size={20} aria-hidden="true" />
              <strong>Sign and retry.</strong> Your agent signs a USDC authorization and repeats the call. <code>@x402/fetch</code>{' '}
              does both steps for you.
            </li>
            <li>
              <ShieldCheckIcon size={20} aria-hidden="true" />
              <strong>Pay only for answers.</strong> The payment settles after a successful response. If a call fails, nothing is
              charged.
            </li>
          </ol>
          <a className={styles.how__link} href="/api/v1/skills" target="_blank" rel="noopener noreferrer">
            Machine-readable catalog <ArrowSquareOutIcon size={14} aria-hidden="true" />
          </a>
        </section>
      </div>

      {openSkill && (
        <NativeDialog ref={dialogRef} className={styles.dialog} lightDismiss aria-label={openSkill.name} onExited={() => setOpenSlug(null)}>
          <div className={styles.dialog__bar}>
            <Link href={`/agents/skills/${openSkill.slug}`} className={styles.dialog__page}>
              Open page <CaretRightIcon size={12} aria-hidden="true" />
            </Link>
            <button type="button" className={styles.dialog__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
              <XIcon size={18} />
            </button>
          </div>
          <SkillDetail skill={openSkill} stats={stats} />
        </NativeDialog>
      )}
    </>
  )
}
