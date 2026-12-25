import { cache } from 'react'
import { notFound } from 'next/navigation'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { appPath } from '@/lib/apps'
import { readId, readLiveApp } from '@/lib/appsServer'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import AppDetail from './_components/AppDetail'
import styles from '../page.module.scss'

export const dynamic = 'force-dynamic'

// The metadata and the page ask for the same listing in one request
const getApp = cache(async (segment) => {
  const id = readId(segment)
  return id ? readLiveApp(id) : null
})

export async function generateMetadata({ params }) {
  const { id } = await params
  const app = await getApp(id).catch(() => null)
  if (!app) return { title: 'App not found', robots: { index: false } }

  const description = app.description.replace(/\s+/g, ' ').slice(0, 200)
  // jpeg because several social crawlers still mishandle webp
  const icon = resolveStorageImageUrl(app.logo, { width: 512, format: 'jpeg' })
  const images = icon ? [{ url: icon, alt: app.name }] : undefined

  return {
    title: app.name,
    description,
    alternates: { canonical: appPath(app.id) },
    // Until a reviewer has looked, a listing is only its owner's word, so search engines wait too
    ...(app.reviewedAt ? {} : { robots: { index: false } }),
    openGraph: { type: 'website', url: appPath(app.id), siteName: process.env.NEXT_PUBLIC_NAME, locale: 'en_US', title: app.name, description, images },
    twitter: { card: 'summary', title: app.name, description, images },
  }
}

export default async function AppPage({ params }) {
  const { id } = await params
  const app = await getApp(id)
  if (!app) notFound()

  return (
    <>
      {/* The page names the app itself, and its metadata already names the tab */}
      <PageTitle name="Apps" changeDocumentTitle={false} backHref="/apps" backLabel="All apps" containerWidth="large" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <AppDetail app={app} />
        </div>
      </div>
    </>
  )
}
