import PlayClash from '../../_components/PlayClash'

/**
 * @file app/games/clash/play/[fighter]/page.jsx
 * @description Fight a hosted agent yourself, by its address.
 */

export async function generateMetadata({ params }) {
  const { fighter } = await params
  const name = 'an agent'
  return {
    title: `Fight ${name} · Hup Clash`,
    description: `Step into the ring against ${name}. It fights on the plan its agent wrote; you fight on your reflexes.`,
    alternates: { canonical: `/games/clash/play/${fighter}` },
  }
}

export default async function PlayClashPage({ params }) {
  const { fighter } = await params
  return <PlayClash fighterId={fighter} />
}
