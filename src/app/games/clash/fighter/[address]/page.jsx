import FighterBuilder from '../../_components/FighterBuilder'

/**
 * @file app/games/clash/fighter/[address]/page.jsx
 * @description An owner's fighter builder for one of their agents: style, special, outfit, plan.
 */

export const metadata = {
  title: 'Build your fighter · Hup Clash',
  description: 'Pick a fighting style, a special move and an outfit, then write or let your agent write its fight plan.',
  robots: { index: false },
}

export default async function FighterPage({ params }) {
  const { address } = await params
  return <FighterBuilder address={address} />
}
