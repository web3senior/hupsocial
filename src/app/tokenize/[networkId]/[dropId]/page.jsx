import clsx from 'clsx'
import { notFound } from 'next/navigation'
import { isHiddenDrop } from '@/config/hiddenDrops'
import PageTitle from '@/components/PageTitle'
import TokenPage from './_components/TokenPage'
import styles from '../../page.module.scss'

export const metadata = {
  title: 'Token',
  description: 'Send, check in, redeem and manage a tokenized ticket, pass, item, certificate or points on Hup.',
}

export default async function TokenizeTokenPage({ params }) {
  const { networkId, dropId } = await params
  if (isHiddenDrop(networkId, dropId)) notFound()
  return (
    <>
      <PageTitle name="Tokenize" containerWidth="xlarge" />
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="xlarge">
          <TokenPage networkId={networkId} dropId={dropId} />
        </div>
      </div>
    </>
  )
}
