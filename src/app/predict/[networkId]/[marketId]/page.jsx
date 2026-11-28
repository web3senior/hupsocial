import { cache } from 'react'
import PageTitle from '@/components/PageTitle'
import MarketDetail from './_components/MarketDetail'
import styles from './page.module.scss'

// Server-side market fetch for generateMetadata, mirroring lib/api's pattern; cache()
// deduplicates if a future server read joins the render
const fetchMarket = cache(async (networkId, marketId) => {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://localhost:3000'
  const response = await fetch(`${baseUrl}/api/v1/predict/${marketId}?networkId=${networkId}`, { next: { revalidate: 30 } })
  if (!response.ok) throw new Error('Market fetch failed')
  return response.json()
})

/* Long enough to read as a sentence, short enough that no crawler truncates it mid-card */
const DESCRIPTION_MAX = 200

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

export async function generateMetadata({ params }, parent) {
  const parentMetadata = await parent
  const { networkId, marketId } = await params
  const marketUrl = `/predict/${networkId}/${marketId}`
  const fallbackDescription = parentMetadata.description || 'Bet on outcomes with friends on Hup.'

  let market = null
  try {
    market = (await fetchMarket(networkId, marketId))?.data?.market ?? null
  } catch {
    // Metadata still ships with the market's own URL and card below
  }

  const title = market?.title || 'Prediction market'
  const description = market?.description ? clip(market.description.replace(/\s+/g, ' ').trim(), DESCRIPTION_MAX) : fallbackDescription

  /* Same shape as a post's metadata (networks/[networkId]/[postId]/page.jsx). No images:
     opengraph-image.jsx in this segment supplies og:image, and leaving them off twitter lets
     Next mirror that card into twitter:image. */
  return {
    title,
    description,

    /* The root layout pins canonical to '/'. X honours rel=canonical, so without this every
       shared market resolved back to the home page and showed the generic site card. */
    alternates: { canonical: marketUrl },

    /* Next replaces the parent openGraph wholesale, so siteName and locale are restated */
    openGraph: {
      type: 'article',
      url: marketUrl,
      siteName: process.env.NEXT_PUBLIC_NAME,
      locale: 'en_US',
      title,
      description,
    },

    twitter: { card: 'summary_large_image', title, description },
  }
}

export default async function Page({ params }) {
  const { networkId, marketId } = await params
  // cache() shares this fetch with generateMetadata — one request per render
  const res = await fetchMarket(networkId, marketId).catch(() => null)

  return (
    <>
      <PageTitle name={res?.data?.market?.title || 'Prediction market'} />
      <div className={styles.page}>
        <div className={`__container ${styles.page__container}`} data-width="small">
          <MarketDetail networkId={networkId} marketId={marketId} />
        </div>
      </div>
    </>
  )
}
