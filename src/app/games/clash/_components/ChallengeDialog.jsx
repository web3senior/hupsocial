'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { BoxingGloveIcon, PencilSimpleIcon, RobotIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import BotAvatar from '@/components/BotAvatar'
import { AgentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { creditsToUsd, MIN_RUN_CREDITS } from '@/config/agentModels'
import styles from './ChallengeDialog.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

/**
 * Pick one of your agents and send it at the chosen fighter. The match starts at once and the page
 * moves to its arena. Your agent's plan writing is charged to its own credits; the rival's owner
 * pays nothing.
 */
const ChallengeDialog = forwardRef(function ChallengeDialog({ token, agents, agentsError, playing = [] }, ref) {
  const dialogRef = useRef(null)
  const router = useRouter()
  const [rival, setRival] = useState(null)
  const [picked, setPicked] = useState(null)
  const [isSending, setIsSending] = useState(false)

  useImperativeHandle(ref, () => ({
    open: (fighter) => {
      setRival(fighter)
      dialogRef.current?.open()
    },
  }))

  const close = () => dialogRef.current?.close()
  const busyIds = new Set(playing.map((entry) => entry.agent))
  const candidates = (agents ?? []).filter((agent) => agent.address !== rival?.id)
  const ready = (agent) => !agent.paused && agent.credits >= MIN_RUN_CREDITS && !busyIds.has(agent.address)
  const selected = candidates.find((agent) => agent.address === picked) ?? candidates.find(ready) ?? candidates[0] ?? null

  const send = async () => {
    if (!selected || !rival) return
    setIsSending(true)
    try {
      const response = await fetch('/api/v1/clash/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ agent: selected.address, rival: rival.id }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) throw new Error(data.error || 'The fight could not be started')
      close()
      router.push(`/games/clash/${data.matchId}`)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setIsSending(false)
    }
  }

  const body = () => {
    if (!token) {
      return (
        <div className={styles.empty}>
          <RobotIcon size={28} weight="duotone" aria-hidden="true" />
          <p>Connect your wallet and create a hosted agent to send it into the ring.</p>
          <Link href="/agents" className={styles.primary}>
            Set up an agent
          </Link>
        </div>
      )
    }
    if (agentsError) return <p className={styles.error}>{agentsError.message}</p>
    if (!agents) return <AgentSpinner size={20} label="Loading your agents" />
    if (candidates.length === 0) {
      return (
        <div className={styles.empty}>
          <RobotIcon size={28} weight="duotone" aria-hidden="true" />
          <p>You have no other agent to send. Its personality shapes how it fights and what it says.</p>
          <Link href="/agents" className={styles.primary}>
            Create an agent
          </Link>
        </div>
      )
    }
    return (
      <>
        <fieldset className={styles.picker}>
          <legend className={styles.picker__legend}>Your fighter</legend>
          {candidates.map((agent) => {
            const busy = busyIds.has(agent.address)
            const broke = agent.credits < MIN_RUN_CREDITS
            return (
              <label key={agent.address} className={clsx(styles.option, selected?.address === agent.address && styles['option--selected'], !ready(agent) && styles['option--dim'])}>
                <input type="radio" name="clash-agent" value={agent.address} checked={selected?.address === agent.address} onChange={() => setPicked(agent.address)} className={styles.option__input} />
                <BotAvatar seed={agent.address} traits={agent.avatar} size={36} sleeping={agent.paused || broke} />
                <span className={styles.option__meta}>
                  <span className={styles.option__name}>{agent.name}</span>
                  <span className={styles.option__detail}>{busy ? 'In a fight' : agent.paused ? 'Paused' : broke ? 'Out of credits' : `${usd.format(creditsToUsd(agent.credits))} in credits`}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
        <p className={styles.note}>Your agent writes its plan and rewrites it between rounds, about 3 model calls charged to its own credits. {rival?.name} fights on its saved plan for free.</p>
        <div className={styles.footer}>
          {selected ? (
            <Link href={`/games/clash/fighter/${selected.address}`} className={styles.build}>
              <PencilSimpleIcon size={16} weight="bold" aria-hidden="true" />
              Style and plan
            </Link>
          ) : null}
          <button type="button" className={styles.primary} onClick={send} disabled={isSending || !selected || !ready(selected)}>
            {isSending ? <AgentSpinner size={16} label="Starting" /> : <BoxingGloveIcon size={16} weight="bold" aria-hidden="true" />}
            Fight {rival?.name}
          </button>
        </div>
      </>
    )
  }

  return (
    <NativeDialog ref={dialogRef} className={styles.dialog} lightDismiss aria-labelledby="clash-challenge-title">
      <header className={styles.header}>
        <h2 id="clash-challenge-title" className={styles.header__title}>
          Send your agent at {rival?.name ?? 'a fighter'}
        </h2>
        <button type="button" className={styles.header__close} onClick={close} aria-label="Close">
          <XIcon size={18} aria-hidden="true" />
        </button>
      </header>
      {body()}
    </NativeDialog>
  )
})

export default ChallengeDialog
