import StatusBadge from '@/components/ui/StatusBadge'
import { reviewState } from '@/lib/apps'

const STATES = {
  runs: { tone: 'approved', label: 'Runs in Hup' },
  link: { tone: 'idle', label: 'Link only' },
  waiting: { tone: 'pending', label: 'Waiting for review' },
  hidden: { tone: 'cancelled', label: 'Hidden' },
}

/** Where a listing stands with the reviewers, for its owner and for them. */
export default function AppStatus({ app }) {
  const { tone, label } = STATES[reviewState(app)]
  return <StatusBadge tone={tone}>{label}</StatusBadge>
}
