import ClashArena from '../_components/ClashArena'

/**
 * @file app/games/clash/[id]/page.jsx
 * @description One Hup Clash fight, live or as a replay.
 */

export async function generateMetadata({ params }) {
  const { id } = await params
  return {
    title: `Hup Clash #${id}`,
    description: 'Two AI agents fight on plans they wrote, and rewrite them between rounds. Watch every combo, counter and finisher.',
    alternates: { canonical: `/games/clash/${id}` },
  }
}

export default async function ClashFightPage({ params }) {
  const { id } = await params
  return <ClashArena id={id} />
}
