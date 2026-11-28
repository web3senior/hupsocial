import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CaretLeftIcon } from '@phosphor-icons/react/dist/ssr'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { SKILLS, skillBySlug } from '@/config/skills'
import SkillDetail from '../_components/SkillDetail'
import styles from './page.module.scss'

/**
 * @file app/agents/skills/[slug]/page.jsx
 * @description One skill's own page, for sharing and search: the same detail the catalog's
 * dialog shows. Static, since the catalog lives in config.
 */

export const dynamicParams = false

export const generateStaticParams = () => SKILLS.map((skill) => ({ slug: skill.slug }))

export async function generateMetadata({ params }) {
  const { slug } = await params
  const skill = skillBySlug(slug)
  if (!skill) return {}
  return {
    title: `${skill.name} skill`,
    description: `${skill.tagline}. ${skill.description}`,
    alternates: { canonical: `/agents/skills/${skill.slug}` },
  }
}

export default async function SkillPage({ params }) {
  const { slug } = await params
  const skill = skillBySlug(slug)
  if (!skill) notFound()

  return (
    <>
      <PageTitle name={skill.name} containerWidth="medium" />
      <div className={clsx('__container', styles.page__container)} data-width="medium">
        <Link href="/agents/skills" className={styles.page__back}>
          <CaretLeftIcon size={14} aria-hidden="true" />
          All skills
        </Link>
        <SkillDetail skill={skill} headingLevel="h1" />
      </div>
    </>
  )
}
