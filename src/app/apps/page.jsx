import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { readDirectory } from '@/lib/appsServer'
import AppsDirectory from './_components/AppsDirectory'
import styles from './page.module.scss'

export const metadata = {
  title: 'Apps',
  description: 'Games and onchain tools you can run inside Hup with the wallet you already use, and a free place to list your own.',
  alternates: { canonical: '/apps' },
}

export const dynamic = 'force-dynamic'

export default async function AppsPage() {
  // The page asks again from the browser, so a database hiccup here costs a skeleton and no more
  const initial = await readDirectory().catch((error) => {
    console.error('[apps] directory:', error.message)
    return undefined
  })

  return (
    <>
      <PageTitle name="Apps" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <AppsDirectory initial={initial} />
        </div>
      </div>
    </>
  )
}
