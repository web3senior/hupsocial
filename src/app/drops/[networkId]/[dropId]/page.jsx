import { notFound } from 'next/navigation'
import PageTitle from '@/components/PageTitle'
import { isHiddenDrop } from '@/config/hiddenDrops'
import DropDetails from './_components/DropDetails'
import styles from './page.module.scss'

// Unlike the listing page there is no indexed API to ask for a title — drop state lives
// onchain only, and the client component reads it there. The static title is enough for
// the tab; DropDetails re-titles once the collection name resolves.
export async function generateMetadata({ params }, parent) {
  const parentMetadata = await parent
  const { dropId } = await params

  return {
    title: `NFT drop #${dropId}`,
    description: parentMetadata.description || 'Mint NFT drops inside posts on Hup.',
  }
}

export default async function Page({ params, searchParams }) {
  const { networkId, dropId } = await params
  // Retired drops (config/hiddenDrops.js) are gone from Hup, even by direct link
  if (isHiddenDrop(networkId, dropId)) notFound()
  // A shared referral link (?ref=0x…) credits its owner with the mints it brings in
  const { ref } = await searchParams

  return (
    <>
      {/* Header clearance + initial title, like the NFT listing page — the spacer must sit
          outside the rounded container. DropDetails re-titles with the drop's name once
          the collection resolves, spacerless so the gap never doubles. */}
      <PageTitle name={`NFT drop #${dropId}`} />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="xlarge">
          <DropDetails networkId={networkId} dropId={dropId} referral={typeof ref === 'string' ? ref : undefined} />
        </div>
      </div>
    </>
  )
}
