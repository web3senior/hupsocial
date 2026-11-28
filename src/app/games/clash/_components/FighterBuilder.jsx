'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { BoxingGloveIcon, FloppyDiskIcon, GameControllerIcon, MagicWandIcon, RobotIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import EmptyState from '@/components/ui/EmptyState'
import { AgentContentSpinner, AgentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { useChatToken } from '@/hooks/useChatToken'
import { fetchAgents } from '@/lib/agentWallet'
import {
  CLASH_OUTFITS,
  CLASH_PLAN_MAX_RULES,
  CLASH_SPECIALS,
  CLASH_SPECIALS_PER_FIGHTER,
  CLASH_SPECIAL_IDS,
  CLASH_STYLES,
  CLASH_STYLE_IDS,
} from '@/config/clash'
import { parsePlan } from '@/lib/clash/plan'
import FighterPreview from './FighterPreview'
import styles from './FighterBuilder.module.scss'

const fetchFighter = (url) =>
  fetch(url, { cache: 'no-store' }).then(async (response) => {
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.success) throw new Error(data.error || 'This fighter could not be loaded')
    return data.fighter
  })

const authJson = async (url, token, method, body) => {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.success) throw new Error(data.error || 'Something went wrong')
  return data
}

/** The form, once the saved build is known; keyed by fighter so a reload starts it fresh. */
function BuilderForm({ fighter, token, onSaved }) {
  const [style, setStyle] = useState(fighter.style)
  const [specials, setSpecials] = useState(fighter.specials)
  const [outfit, setOutfit] = useState(fighter.outfit)
  const [planText, setPlanText] = useState(fighter.plan.join('\n'))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(null)
  const [saved, setSaved] = useState(() => ({
    style: fighter.style,
    specials: fighter.specials,
    outfit: fighter.outfit,
    plan: fighter.plan.join('\n'),
  }))

  const parsed = useMemo(() => parsePlan(planText), [planText])
  const toggleSpecial = (id) =>
    setSpecials((current) =>
      current.includes(id)
        ? current.length > 1
          ? current.filter((entry) => entry !== id)
          : current
        : [...current, id].slice(-CLASH_SPECIALS_PER_FIGHTER)
    )
  const errorByLine = useMemo(() => new Map(parsed.errors.map((entry) => [entry.line, entry.error])), [parsed])
  const lines = planText.split('\n')
  const valid = parsed.errors.length === 0 && parsed.rules.length >= 2
  // The preview fights on the last plan that parsed, so a half-typed line never breaks it
  const [lastGoodPlan, setLastGoodPlan] = useState(fighter.plan)
  if (valid && parsed.lines.join('\n') !== lastGoodPlan.join('\n')) setLastGoodPlan(parsed.lines)
  const dirty =
    style !== saved.style ||
    specials.join(',') !== saved.specials.join(',') ||
    JSON.stringify(outfit) !== JSON.stringify(saved.outfit) ||
    planText !== saved.plan

  const draft = async () => {
    setBusy('draft')
    try {
      const data = await authJson(`/api/v1/clash/fighters/${fighter.id}/draft`, token, 'POST', { style, specials })
      setPlanText(data.plan.join('\n'))
      setNote(data.note ?? '')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      const data = await authJson(`/api/v1/clash/fighters/${fighter.id}`, token, 'PUT', { style, specials, outfit, plan: parsed.lines })
      toast('Fighter saved', 'success')
      setSaved({ style, specials, outfit, plan: planText })
      onSaved(data.fighter)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={styles.builder}>
      <aside className={styles.builder__preview}>
        <FighterPreview
          name={fighter.name}
          traits={fighter.traits}
          style={style}
          specials={specials}
          outfit={outfit}
          plan={lastGoodPlan}
          planIsDraft={!valid}
        />
      </aside>

      <div className={styles.builder__form}>
        <section className={styles.block} aria-labelledby="fighter-style">
          <h2 id="fighter-style" className={styles.block__title}>
            Style
          </h2>
          <div className={styles.grid}>
            {CLASH_STYLE_IDS.map((id) => (
              <label key={id} className={clsx(styles.option, style === id && styles['option--on'])}>
                <input type="radio" name="style" checked={style === id} onChange={() => setStyle(id)} className={styles.option__input} />
                <strong>{CLASH_STYLES[id].name}</strong>
                <span>{CLASH_STYLES[id].blurb}</span>
              </label>
            ))}
          </div>
        </section>

        <section className={styles.block} aria-labelledby="fighter-special">
          <h2 id="fighter-special" className={styles.block__title}>
            Special moves · pick {CLASH_SPECIALS_PER_FIGHTER}
          </h2>
          <div className={styles.grid}>
            {CLASH_SPECIAL_IDS.map((id) => (
              <label key={id} className={clsx(styles.option, specials.includes(id) && styles['option--on'])}>
                <input
                  type="checkbox"
                  name="specials"
                  checked={specials.includes(id)}
                  onChange={() => toggleSpecial(id)}
                  className={styles.option__input}
                />
                <strong>{CLASH_SPECIALS[id].name}</strong>
                <span>{CLASH_SPECIALS[id].blurb}</span>
              </label>
            ))}
          </div>
        </section>

        <section className={styles.block} aria-labelledby="fighter-outfit">
          <h2 id="fighter-outfit" className={styles.block__title}>
            Outfit
          </h2>
          <p className={styles.block__hint}>Colour, eyes and head come from {fighter.name}&rsquo;s avatar.</p>
          <div className={styles.outfit}>
            {Object.entries(CLASH_OUTFITS).map(([slot, options]) => (
              <fieldset key={slot} className={styles.outfit__slot}>
                <legend>{slot === 'gloves' ? 'Gloves' : slot === 'gear' ? 'Gear' : 'Move trail'}</legend>
                <div className={styles.chips}>
                  {Object.entries(options).map(([id, label]) => (
                    <label key={id} className={clsx(styles.chip, outfit[slot] === id && styles['chip--on'])}>
                      <input
                        type="radio"
                        name={`outfit-${slot}`}
                        checked={outfit[slot] === id}
                        onChange={() => setOutfit((current) => ({ ...current, [slot]: id }))}
                        className={styles.option__input}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </section>

        <section className={styles.block} aria-labelledby="fighter-plan">
          <div className={styles.block__head}>
            <h2 id="fighter-plan" className={styles.block__title}>
              Game plan
            </h2>
            <button type="button" className={styles.secondary} onClick={draft} disabled={busy !== null}>
              {busy === 'draft' ? <AgentSpinner size={16} label="Writing" /> : <MagicWandIcon size={16} weight="bold" aria-hidden="true" />}
              Let {fighter.name} write it
            </button>
          </div>
          <p className={styles.block__hint}>
            One rule per line, top rule first, at most {CLASH_PLAN_MAX_RULES}. Your agent also rewrites its plan before each fight and at
            halftime.
          </p>
          {note ? <p className={styles.note}>&ldquo;{note}&rdquo;</p> : null}
          <div className={styles.editor}>
            <ol className={styles.editor__gutter} aria-hidden="true">
              {lines.map((_, index) => (
                <li key={index} className={clsx(errorByLine.has(index + 1) && styles['editor__mark--bad'])}>
                  {index + 1}
                </li>
              ))}
            </ol>
            <textarea
              className={styles.editor__input}
              value={planText}
              onChange={(event) => setPlanText(event.target.value)}
              rows={Math.max(8, lines.length + 1)}
              spellCheck={false}
              aria-label="Game plan, one rule per line"
              aria-invalid={!valid}
            />
          </div>
          {parsed.errors.length ? (
            <ul className={styles.errors} role="alert">
              {parsed.errors.slice(0, 4).map((entry) => (
                <li key={entry.line}>
                  Line {entry.line}: {entry.error}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.ok}>{parsed.rules.length} rules, all valid.</p>
          )}
          <details className={styles.help}>
            <summary>Plan words</summary>
            <p>
              <strong>Conditions:</strong> close, mid, far, cornered, rival cornered, rival attacking / recovering / blocking / blocking
              high / blocking low / crouching / jumping / running / stunned / juggled / down / dazed / idle, my hp &lt; 30%, rival hp &lt;
              20%, energy &gt;= 50, time &lt; 10, rival blocked 2x, rival used sweep, chance 30%
            </p>
            <p>
              <strong>Attacks:</strong> jab, punch, kick, roundhouse (high/mid), crouch-jab, crouch-kick, sweep (low), uppercut, jump-punch,
              jump-kick (overhead), throw, your specials by name, super, finisher
            </p>
            <p>
              <strong>Steps:</strong> approach, retreat, run, backdash, jump, jump-forward, jump-back, crouch, block, crouch-block, wait ·{' '}
              <strong>Combos:</strong> combo jab-punch-kick
            </p>
          </details>
        </section>

        <div className={styles.actions}>
          <span className={clsx(styles.actions__state, dirty && styles['actions__state--dirty'])}>
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <Link href={`/games/clash/play/${fighter.id}`} className={styles.secondary}>
            <GameControllerIcon size={16} weight="bold" aria-hidden="true" />
            Fight it yourself
          </Link>
          <button type="button" className={styles.primary} onClick={save} disabled={!valid || !dirty || busy !== null}>
            {busy === 'save' ? <AgentSpinner size={16} label="Saving" /> : <FloppyDiskIcon size={16} weight="bold" aria-hidden="true" />}
            Save fighter
          </button>
        </div>
      </div>
    </div>
  )
}

/** /games/clash/fighter/[address]: the owner's fighter builder for one of their agents. */
export default function FighterBuilder({ address }) {
  const { address: wallet } = useConnection()
  const token = useChatToken(wallet)
  const { data: fighter, error, mutate } = useSWR(`/api/v1/clash/fighters/${address}`, fetchFighter, { revalidateOnFocus: false })
  const { data: agents } = useSWR(token ? ['clash-builder-agents', token] : null, () => fetchAgents(token), { revalidateOnFocus: false })
  const owns = agents?.some((agent) => agent.address?.toLowerCase() === String(address).toLowerCase())

  const shell = (children) => (
    <>
      <PageTitle
        name={fighter ? `${fighter.name}'s fighter` : 'Your fighter'}
        backHref="/games/clash"
        backLabel="Hup Clash"
        containerWidth="large"
      />
      <div className={clsx('__container', styles.page)} data-width="large">
        {children}
      </div>
    </>
  )

  if (error)
    return shell(
      <EmptyState icon={BoxingGloveIcon} size="lg">
        {error.message}
      </EmptyState>
    )
  if (!fighter || (token && !agents)) return shell(<AgentContentSpinner />)
  if (!wallet || !token || !owns) {
    return shell(
      <EmptyState
        icon={RobotIcon}
        size="lg"
        action={
          <Link href={`/games/clash/play/${address}`} className={styles.secondary}>
            <GameControllerIcon size={16} weight="bold" aria-hidden="true" />
            Fight {fighter.name} instead
          </Link>
        }
      >
        {!wallet
          ? 'Only its owner can build this fighter. Connect the wallet that owns this agent.'
          : 'Only its owner can build this fighter, and this agent belongs to another account.'}
      </EmptyState>
    )
  }

  return shell(
    <BuilderForm
      key={`${fighter.id}-${fighter.saved}`}
      fighter={fighter}
      token={token}
      onSaved={(next) => mutate(next, { revalidate: false })}
    />
  )
}
