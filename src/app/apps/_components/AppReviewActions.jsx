'use client'

import { useState } from 'react'
import { useConnection, useSignMessage } from 'wagmi'
import { EyeIcon, EyeSlashIcon, LinkIcon, PlayIcon, StarIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import { useAppsRefresh } from '@/hooks/useApps'
import { requestAuthNonce } from '@/lib/api'
import { reviewMessage, reviewState } from '@/lib/apps'
import AppButton from './AppButton'
import { problemText } from './problemText'

const DECISIONS = {
  approve: { label: 'Let it run in Hup', icon: PlayIcon, tone: 'primary', done: 'can run inside Hup now' },
  link: { label: 'Keep as a link', icon: LinkIcon, done: 'stays on Hup as a link' },
  hide: { label: 'Hide', icon: EyeSlashIcon, tone: 'danger', done: 'is hidden' },
  restore: { label: 'Show again', icon: EyeIcon, done: 'is back on Hup' },
  // A pick by Hup, free and without an end. A paid spot is the owner's own affair.
  feature: { label: 'Feature for free', icon: StarIcon, done: 'is featured' },
  unfeature: { label: 'Stop featuring', icon: StarIcon, done: 'is no longer featured' },
}

const decisionsFor = (app) =>
  ({
    waiting: ['approve', 'link', 'hide'],
    link: ['approve', 'hide'],
    runs: [app.isPick ? 'unfeature' : 'feature', 'link', 'hide'],
    hidden: ['restore'],
  })[reviewState(app)]

/**
 * App Review Actions
 * What a reviewer can decide about one app. Every decision is its own signature over the listing
 * as it is on screen, which is also why none of them asks "are you sure?" first.
 * @param {object} props.app
 * @param {() => void} [props.onDone] After a decision went through.
 */
export default function AppReviewActions({ app, onDone }) {
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const refresh = useAppsRefresh()
  const [busy, setBusy] = useState(null)

  const decide = async (action) => {
    setBusy(action)
    try {
      const nonce = await requestAuthNonce(address)
      if (!nonce) throw new Error('Hup didn’t answer. Try again.')
      const signature = await signMessageAsync({ message: reviewMessage({ action, app, nonce }) })
      await stocksRequest('/api/v1/apps/moderation', null, { method: 'POST', body: JSON.stringify({ id: app.id, action, wallet: address, nonce, signature, chainId }) })
      toast(`${app.name} ${DECISIONS[action].done}`, 'success')
    } catch (error) {
      toast(problemText(error), 'error')
    }
    // Read again after a failure too: the usual one is that the listing changed under the reviewer
    await refresh()
    setBusy(null)
    onDone?.()
  }

  return decisionsFor(app).map((action) => {
    const { label, icon, tone } = DECISIONS[action]
    return (
      <AppButton key={action} icon={icon} tone={tone} isBusy={busy === action} disabled={busy !== null || !address} onClick={() => decide(action)}>
        {label}
      </AppButton>
    )
  })
}
