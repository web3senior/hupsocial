import { Suspense } from 'react'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import TokenizeWizard from './_components/TokenizeWizard'
import styles from './page.module.scss'

export const metadata = {
  title: 'Tokenize',
  description: 'Turn tickets, passes, products, real items, certificates and loyalty points into tokens, with no company needed.',
}

export default function TokenizePage() {
  return (
    <>
      <PageTitle name="Tokenize" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          {/* The wizard reads ?template= from the query string, which needs a boundary */}
          <Suspense fallback={null}>
            <TokenizeWizard />
          </Suspense>
        </div>
      </div>
    </>
  )
}
