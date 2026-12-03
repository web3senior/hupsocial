/* @file app/admin/island-seasons/page.jsx */
'use client'

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { parseEther } from 'viem'
import { lukso } from 'wagmi/chains'
import { useConfig, useConnection } from 'wagmi'
import { sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import PageTitle from '@/components/PageTitle'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import useAdminPass from '../_components/useAdminPass'
import styles from './page.module.scss'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const ADMIN_KEY = '/api/v1/admin/island-seasons'
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })

/** A datetime-local value for a date. */
const localInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

/**
 * The admin's Hup Island seasons: start a season with a LYX jackpot (its chest is hidden on a random
 * mini island), watch how many hunters hold golden jackpot pieces, and pay the winner from this wallet
 * on LUKSO in one click, which records the transfer. A season nobody has won can be edited (name,
 * jackpot, dates), or ended early so its jackpot rolls into a new one.
 */
export default function IslandSeasonsAdminPage() {
  const config = useConfig()
  const { address, isConnected, chain } = useConnection()
  const isAdmin = isConnected && address?.toLowerCase() === ADMIN_WALLET
  const adminPass = useAdminPass(isAdmin ? address : undefined)
  const { data: seasons, mutate } = useSWR(isAdmin && adminPass.unlocked ? ADMIN_KEY : null, adminPass.adminFetch)
  const [form, setForm] = useState(() => {
    const start = new Date()
    return { name: 'Season 1', jackpotLyx: '300', potShare: '20', startsAt: localInput(start), endsAt: localInput(new Date(start.getTime() + 28 * 86400000)) }
  })
  const [busy, setBusy] = useState(null)
  // The season being edited, or null when the form starts a new one
  const [editing, setEditing] = useState(null)
  // The season whose proof is open
  const [proofId, setProofId] = useState(null)
  const { data: proof } = useSWR(isAdmin && adminPass.unlocked && proofId ? `${ADMIN_KEY}?proof=${proofId}` : null, adminPass.adminFetch)

  const gate = (content) => (
    <>
      <PageTitle name="Island seasons" />
      <div className={clsx('__container', styles.admin)} data-width="large">
        <div className={styles.admin__card}>{content}</div>
      </div>
    </>
  )
  if (!isConnected) return gate(<p>Connect your wallet to continue.</p>)
  if (!isAdmin) return gate(<p>You do not have permission to access this page.</p>)
  if (!adminPass.unlocked) {
    return gate(
      <>
        <p>Sign once with the admin wallet to open this page. The pass lasts 8 hours in this tab.</p>
        <button type="button" className={styles.admin__primary} onClick={adminPass.unlock} disabled={adminPass.signing}>
          {adminPass.signing ? 'Signing…' : 'Sign to continue'}
        </button>
        {adminPass.error && <p className={styles.admin__error}>{adminPass.error}</p>}
      </>,
    )
  }

  const post = async (body, done) => {
    setBusy(body.action + (body.id ?? ''))
    try {
      const response = await fetch(ADMIN_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(done, 'success')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    const values = { name: form.name, jackpotLyx: Number(form.jackpotLyx), potShare: Number(form.potShare), startsAt: new Date(form.startsAt).getTime(), endsAt: new Date(form.endsAt).getTime() }
    if (editing) {
      await post({ action: 'update', id: editing, ...values }, `${form.name} updated`)
      setEditing(null)
    } else {
      await post({ action: 'create', ...values }, `${form.name} started`)
    }
  }

  const startEditing = (season) => {
    setEditing(season.id)
    setForm({ name: season.name, jackpotLyx: String(season.baseLyx ?? season.jackpotLyx), potShare: String(Math.round((season.potShare ?? 0.2) * 100)), startsAt: localInput(new Date(season.startsAt)), endsAt: localInput(new Date(season.endsAt)) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Sends the jackpot from this wallet on LUKSO, then records the transfer
  const pay = async (season) => {
    setBusy(`pay${season.id}`)
    try {
      if (chain?.id !== lukso.id) await switchChain(config, { chainId: lukso.id })
      const hash = await sendTransaction(config, { to: season.winner, value: parseEther(String(season.jackpotLyx)), chainId: lukso.id })
      await waitForTransactionReceipt(config, { chainId: lukso.id, hash })
      await post({ action: 'paid', id: season.id, txHash: hash }, `${lyx.format(season.jackpotLyx)} LYX sent to the winner`)
    } catch (error) {
      toast(error.shortMessage || error.message, 'error')
      setBusy(null)
    }
  }

  const field = (key) => ({ value: form[key], onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })) })

  return (
    <>
      <PageTitle name="Island seasons" />
      <div className={clsx('__container', styles.admin)} data-width="large">
        <form className={styles.admin__card} onSubmit={submit}>
          <h2 className={styles.admin__heading}>{editing ? `Edit ${form.name}` : 'Start a season'}</h2>
          <p className={styles.admin__lead}>
            A LYX jackpot chest is hidden on a random mini island. Any dig can turn up a golden jackpot piece (8%), at most one per player a UTC day, so nobody finishes the map in under four days. Free digs and spots refresh every 12 hours, and each player digs at most 20 spots a day. The pot starts at the jackpot below and grows by the share you set of every dig pack and shovel sold during the season. The first with all four pieces to dig the chest wins; you pay them from this wallet below.
          </p>
          <div className={styles.admin__grid}>
            <label className={styles.admin__field}>
              <span>Name</span>
              <input className={styles.admin__input} {...field('name')} required maxLength={64} />
            </label>
            <label className={styles.admin__field}>
              <span>Jackpot (LYX)</span>
              <input className={styles.admin__input} {...field('jackpotLyx')} inputMode="decimal" required />
            </label>
            <label className={styles.admin__field}>
              <span>Share of shovel and dig sales added to the pot (%)</span>
              <input className={styles.admin__input} {...field('potShare')} inputMode="decimal" />
            </label>
            <label className={styles.admin__field}>
              <span>Starts</span>
              <input className={styles.admin__input} type="datetime-local" {...field('startsAt')} required />
            </label>
            <label className={styles.admin__field}>
              <span>Ends</span>
              <input className={styles.admin__input} type="datetime-local" {...field('endsAt')} required />
            </label>
          </div>
          <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
            <button type="submit" className={styles.admin__primary} disabled={Boolean(busy)}>
              {busy === 'create' || busy === `update${editing}` ? (
                <>
                  <Spinner size={14} label="Saving" /> Saving…
                </>
              ) : editing ? (
                'Save changes'
              ) : (
                'Start season'
              )}
            </button>
            {editing && (
              <button type="button" className={styles.admin__secondary} onClick={() => setEditing(null)} disabled={Boolean(busy)}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <DiggingCard adminPass={adminPass} />

        <section className={styles.admin__card}>
          <h2 className={styles.admin__heading}>Seasons</h2>
          {!seasons ? (
            <ContentSpinner />
          ) : !seasons.length ? (
            <p className={styles.admin__lead}>No seasons yet.</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                <thead>
                  <tr>
                    <th>Season</th>
                    <th>Jackpot</th>
                    <th>Window</th>
                    <th>Hunters</th>
                    <th>Winner</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((season) => {
                    const running = season.running
                    return (
                      <tr key={season.id}>
                        <td>
                          <strong>{season.name}</strong>
                          <span className={styles.admin__muted}> chest on island #{season.chestPlot}</span>
                        </td>
                        <td>
                          {lyx.format(season.jackpotLyx)} LYX
                          {season.potAddedLyx > 0 && (
                            <span className={styles.admin__muted}>
                              {' '}
                              ({lyx.format(season.baseLyx)} + {lyx.format(season.potAddedLyx)} from sales)
                            </span>
                          )}
                          <span className={styles.admin__muted}> · {Math.round(season.potShare * 100)}% of sales</span>
                        </td>
                        <td className={styles.admin__muted}>
                          {dateTime.format(season.startsAt)} → {dateTime.format(season.endsAt)}
                        </td>
                        <td>
                          {season.hunters}
                          <span className={styles.admin__muted}> · {season.complete} with all 4</span>
                        </td>
                        <td>{season.winner ? <Profile creator={season.winner} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" /> : <span className={styles.admin__muted}>{running ? 'Not found yet' : 'Unclaimed'}</span>}</td>
                        <td className={styles.admin__actions}>
                          {season.winner && !season.paidTx && (
                            <button type="button" className={styles.admin__primary} onClick={() => pay(season)} disabled={Boolean(busy)}>
                              {busy === `pay${season.id}` ? <Spinner size={14} label="Paying" /> : `Send ${lyx.format(season.jackpotLyx)} LYX`}
                            </button>
                          )}
                          {season.paidTx && (
                            <a href={`https://explorer.execution.mainnet.lukso.network/tx/${season.paidTx}`} target="_blank" rel="noreferrer" className={styles.admin__muted}>
                              Paid ↗
                            </a>
                          )}
                          <button type="button" className={styles.admin__secondary} onClick={() => setProofId(proofId === season.id ? null : season.id)}>
                            {proofId === season.id ? 'Hide proof' : 'Proof'}
                          </button>
                          {!season.winner && (
                            <button type="button" className={styles.admin__secondary} onClick={() => startEditing(season)} disabled={Boolean(busy)}>
                              Edit
                            </button>
                          )}
                          {running && (
                            <button type="button" className={styles.admin__secondary} onClick={() => post({ action: 'end', id: season.id }, `${season.name} ended`)} disabled={Boolean(busy)}>
                              End now
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {proofId && (
          <section className={styles.admin__card}>
            <div className={styles.admin__actions} style={{ justifyContent: 'space-between' }}>
              <h2 className={styles.admin__heading}>Proof{proof ? `: ${proof.name}` : ''}</h2>
              {proof && (
                <button type="button" className={styles.admin__secondary} onClick={() => downloadProof(proof)}>
                  Download CSV
                </button>
              )}
            </div>
            {!proof ? (
              <ContentSpinner />
            ) : (
              <>
                <p className={styles.admin__lead}>
                  Times are when the server recorded each event (UTC shown in the CSV). Each piece shows the dig that found it: its day, its spot, and whether it was a free or a bought dig.
                  {proof.winner &&
                    ` The winning dig started ${dateTime.format(proof.wonDigStartedAt)} and was won ${dateTime.format(proof.wonAt)}.`}
                </p>
                {!proof.hunters.length ? (
                  <p className={styles.admin__lead}>Nobody has found a golden piece yet.</p>
                ) : (
                  <div className={styles['admin__table-wrap']}>
                    <table className={styles.admin__table}>
                      <thead>
                        <tr>
                          <th>Hunter</th>
                          <th>Pieces (found · day · spot · dig)</th>
                          <th>Completed all four</th>
                        </tr>
                      </thead>
                      <tbody>
                        {proof.hunters.map((hunter) => (
                          <tr key={hunter.wallet}>
                            <td>
                              <Profile creator={hunter.wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
                              {hunter.wallet === proof.winner && <strong> 👑 winner</strong>}
                            </td>
                            <td className={styles.admin__muted}>
                              {hunter.pieces.map((piece) => (
                                <div key={piece.piece}>
                                  {piece.piece}: {dateTime.format(piece.foundAt)} · {piece.digDay ?? '–'} · #{piece.spot ?? '–'} · {piece.source ?? '–'}
                                </div>
                              ))}
                            </td>
                            <td>{hunter.completedAt ? dateTime.format(hunter.completedAt) : <span className={styles.admin__muted}>{hunter.pieces.length}/4</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </>
  )
}

/** Saves a season's proof as a CSV: one row per golden piece found, with UTC times. */
/**
 * Digging: this 12-hour round's spots and one player's digs. "Reset spots" brings back every spot dug
 * this round in the same places (asking a second click first); "Refill" gives one wallet its free
 * digs for the round back and clears its count toward today's cap. Neither touches finds, coins or
 * points, and the cap keeps its own count, so a round reset hands no one extra digs.
 */
function DiggingCard({ adminPass }) {
  const roundKey = `${ADMIN_KEY}?round=1`
  const { data: round, mutate } = useSWR(roundKey, adminPass.adminFetch, { refreshInterval: 15_000 })
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [wallet, setWallet] = useState('')

  const send = async (body, done) => {
    setBusy(body.action)
    try {
      const response = await fetch(ADMIN_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not do that')
      toast(done(result.data), 'success')
      await mutate()
      return true
    } catch (error) {
      toast(error.message, 'error')
      return false
    } finally {
      setBusy(null)
      setConfirming(false)
    }
  }

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Digging</h2>
      <p className={styles.admin__lead}>
        {round
          ? `This round (${round.period}) ends ${dateTime.format(round.endsAt)}. ${round.dug} spots dug so far, of ${round.spots} public spots plus owners' private ones.`
          : 'Loading this round…'}
      </p>
      <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
        {confirming ? (
          <>
            <button type="button" className={styles.admin__primary} disabled={Boolean(busy)} onClick={() => send({ action: 'reset-round' }, (data) => `${data.restored} spots are back`)}>
              {busy === 'reset-round' ? <><Spinner size={14} label="Resetting" /> Resetting…</> : 'Yes, bring every spot back'}
            </button>
            <button type="button" className={styles.admin__secondary} onClick={() => setConfirming(false)} disabled={Boolean(busy)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className={styles.admin__secondary} onClick={() => setConfirming(true)} disabled={Boolean(busy) || !round?.dug}>
            Reset this round&apos;s spots
          </button>
        )}
      </div>
      <form
        className={styles.admin__actions}
        style={{ justifyContent: 'flex-start' }}
        onSubmit={async (event) => {
          event.preventDefault()
          if (await send({ action: 'reset-digger', wallet }, (data) => `Refilled ${data.wallet.slice(0, 6)}…${data.wallet.slice(-4)}`)) setWallet('')
        }}
      >
        <input className={styles.admin__input} value={wallet} onChange={(event) => setWallet(event.target.value)} placeholder="Wallet address (0x…)" aria-label="Wallet to refill" spellCheck={false} />
        <button type="submit" className={styles.admin__secondary} disabled={Boolean(busy) || !wallet.trim()}>
          {busy === 'reset-digger' ? <><Spinner size={14} label="Refilling" /> Refilling…</> : 'Refill free digs and cap'}
        </button>
      </form>
    </section>
  )
}

function downloadProof(proof) {
  const iso = (ms) => (ms ? new Date(ms).toISOString() : '')
  const rows = [['season', 'wallet', 'piece', 'found_at_utc', 'dig_day', 'spot', 'dig', 'completed_all_four_utc', 'winner']]
  for (const hunter of proof.hunters) {
    for (const piece of hunter.pieces) {
      rows.push([proof.name, hunter.wallet, piece.piece, iso(piece.foundAt), piece.digDay ?? '', piece.spot ?? '', piece.source ?? '', iso(hunter.completedAt), hunter.wallet === proof.winner ? 'yes' : ''])
    }
  }
  rows.push([])
  rows.push(['jackpot_lyx', proof.jackpotLyx])
  rows.push(['winning_dig_started_utc', iso(proof.wonDigStartedAt)])
  rows.push(['won_at_utc', iso(proof.wonAt)])
  rows.push(['paid_tx', proof.paidTx ?? ''])
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = `${proof.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-proof.csv`
  link.click()
  URL.revokeObjectURL(link.href)
}
