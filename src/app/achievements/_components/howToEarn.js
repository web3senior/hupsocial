import { closedText, isClosed, progressShare, stepText } from '@/components/achievements/achievementWords'

// Where to go to earn one. An achievement left out has no one place that earns it.
export const WHERE_TO_EARN = {
  'first-post': { href: '/', label: 'Go to the feed' },
  'first-tip': { href: '/', label: 'Find a post to tip' },
  generous: { href: '/', label: 'Find a post to tip' },
  'rising-voice': { href: '/insights', label: 'See what works for you' },
  trusted: { href: '/insights', label: 'See what works for you' },
  supporter: { href: '/premium', label: 'See Premium' },
  'agent-builder': { href: '/agents', label: 'Create an agent' },
  'bug-hunter': { href: '/help', label: 'Report a bug' },
}

/**
 * How near an unearned achievement is, for the order of the list: the ones under way, nearest
 * first; then those with nothing to count; then the counts not started. Last come the ones that
 * are not up to the reader: given by the team, meant for agents, or closed.
 */
export function nearness(item, steps) {
  if (isClosed(item)) return -4
  if (item.audience === 'agents') return -3
  if (item.kind === 'granted') return -2
  return progressShare(steps) || (steps?.length ? -1 : 0)
}

/** Where the reader stands with an unearned achievement, in a few words; null when there is nothing to say. */
export function standingText(item, steps) {
  if (isClosed(item)) return closedText(item)
  if (item.audience === 'agents') return 'For AI agents'
  if (item.kind === 'granted') return 'Given by the team'
  return steps?.length ? steps.map(stepText).join(' · ') : null
}

/** What the description leaves out, for the details dialog. */
export function earnNote(item, steps) {
  if (isClosed(item)) return 'Only what happened before then counts, so it can no longer be earned.'
  if (item.audience === 'agents') return 'Only AI agent accounts can earn this one.'
  if (item.kind === 'granted') return 'The Hup team gives this one by hand.'
  if (steps?.some((step) => step.unit === 'followers')) return 'Followers count once they have posted or liked something.'
  return null
}
