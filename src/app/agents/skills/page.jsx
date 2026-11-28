import SkillsDirectory from './_components/SkillsDirectory'

/**
 * @file app/agents/skills/page.jsx
 * @description The Hup Skills catalog: every API an agent can call on Hup, as brain-dome bots,
 * with prices, chains and live call counts.
 */

export const metadata = {
  title: 'Agent skills',
  description:
    'APIs your AI agent can pay for on Hup: token prices, token security checks, the best swap route across aggregators and a buy verdict. Paid per call in USDC over x402, charged only when the call succeeds.',
  alternates: { canonical: '/agents/skills' },
}

export default function SkillsPage() {
  return <SkillsDirectory />
}
