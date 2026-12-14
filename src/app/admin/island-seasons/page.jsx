/* @file app/admin/island-seasons/page.jsx */
'use client'

import { useState } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import clsx from 'clsx'
import { formatEther, parseEther } from 'viem'
import { lukso } from 'wagmi/chains'
import { useConfig, useConnection } from 'wagmi'
import { deployContract, sendTransaction, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import marketArtifact from '@/abis/HupIslandMarket.deploy.json'
import PageTitle from '@/components/PageTitle'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import Pagination from '@/components/ui/Pagination'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { digHaul, digPaid, digPlace, digShovel, roundLabel } from '@/components/island/digLog'
import { COIN_GLYPH, DIG_PERIOD_HOURS, PEARL_GLYPH, SHOVELS } from '@/config/islandDig'
import { PLOT_TIERS } from '@/config/islandPlots'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import useAdminPass from '../_components/useAdminPass'
import AdsCard from './_components/AdsCard'
import LocalsCard from './_components/LocalsCard'
import ThemesCard from './_components/ThemesCard'
import styles from './page.module.scss'

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET_ADDRESS?.toLowerCase()
const ADMIN_KEY = '/api/v1/admin/island-seasons'
const DOG_KEY = '/api/v1/admin/island-dog'
const MARKET_KEY = '/api/v1/admin/island-market'
// The market contract's fee to start with, in percent of the price
const DEFAULT_MARKET_FEE = '5'
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
// Rows on one page of the rounds and owners tables, and of one wallet's digs
const PAGE_SIZE = 25

/**
 * One page of rows already in the browser. The page is held to the last one when the rows shrink;
 * callers send it back to 1 with `setPage` when what the rows mean changes (another round, filter).
 */
function usePaged(rows, size = PAGE_SIZE) {
  const [page, setPage] = useState(1)
  const list = rows ?? []
  const pages = Math.max(1, Math.ceil(list.length / size))
  const current = Math.min(page, pages)
  return { rows: list.slice((current - 1) * size, current * size), page: current, pages, setPage }
}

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
  // The season whose prize, sent from another wallet, is being recorded: its id and the pasted hash
  const [recording, setRecording] = useState(null)
  const [recordTx, setRecordTx] = useState('')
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
      return true
    } catch (error) {
      toast(error.message, 'error')
      return false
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

  // Records a prize sent from any wallet: the server checks the transfer to the winner on LUKSO
  const record = async (event, season) => {
    event.preventDefault()
    if (await post({ action: 'paid', id: season.id, txHash: recordTx.trim() }, `${season.name} marked paid`)) {
      setRecording(null)
      setRecordTx('')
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

        <OwnersCard adminPass={adminPass} />
        <CocoCard adminPass={adminPass} />
        <LocalsCard adminPass={adminPass} />
        <MarketCard adminPass={adminPass} config={config} address={address} chain={chain} />
        <ThemesCard adminPass={adminPass} />
        <AdsCard adminPass={adminPass} config={config} chain={chain} />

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
                          {season.winner && !season.paidTx && recording !== season.id && (
                            <button type="button" className={styles.admin__secondary} onClick={() => setRecording(season.id)} disabled={Boolean(busy)} title="Already sent the prize from another wallet? Paste its transaction.">
                              Record payment
                            </button>
                          )}
                          {season.winner && !season.paidTx && recording === season.id && (
                            <form className={styles.admin__record} onSubmit={(event) => record(event, season)}>
                              <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={recordTx} onChange={(event) => setRecordTx(event.target.value)} placeholder="LUKSO transaction hash, 0x…" aria-label="Transaction that paid the winner" required autoFocus spellCheck={false} />
                              <button type="submit" className={styles.admin__primary} disabled={Boolean(busy) || !recordTx.trim()}>
                                {busy === `paid${season.id}` ? <Spinner size={14} label="Checking" /> : 'Save'}
                              </button>
                              <button type="button" className={styles.admin__secondary} onClick={() => setRecording(null)}>
                                Cancel
                              </button>
                            </form>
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

/**
 * Digging: this dig round's spots and one player's digs. "Reset spots" brings back every spot dug
 * this round in the same places (asking a second click first); "Show digs" opens a wallet's counts and
 * dig log below; "Refill" gives one wallet its free digs for the round back and clears its count
 * toward today's cap. Neither touches finds, coins or points, and the cap keeps its own count, so a
 * round reset hands no one extra digs.
 */
function DiggingCard({ adminPass }) {
  const roundKey = `${ADMIN_KEY}?round=1`
  const { data: round, mutate } = useSWR(roundKey, adminPass.adminFetch, { refreshInterval: 15_000 })
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [wallet, setWallet] = useState('')
  // The wallet whose digs the log shows, or null for everyone's latest
  const [lookup, setLookup] = useState(null)
  // The page of everyone's digs (the server pages it); one wallet's digs page in the browser
  const [logPage, setLogPage] = useState(1)
  const logKey = lookup ? `${ADMIN_KEY}?digs=1&wallet=${encodeURIComponent(lookup)}` : `${ADMIN_KEY}?digs=1&page=${logPage}`
  const typed = wallet.trim().toLowerCase()
  const validWallet = /^0x[0-9a-f]{40}$/.test(typed)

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
      await Promise.all([mutate(), globalMutate(logKey)])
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
    <>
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
        {/* Enter shows the wallet's digs (it only reads); refilling takes its own click */}
        <form
          className={styles.admin__actions}
          style={{ justifyContent: 'flex-start' }}
          onSubmit={(event) => {
            event.preventDefault()
            if (validWallet) setLookup(typed)
            else toast('Enter a wallet address (0x…)', 'error')
          }}
        >
          <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={wallet} onChange={(event) => setWallet(event.target.value)} placeholder="Wallet address (0x…)" aria-label="Wallet" spellCheck={false} />
          <button type="submit" className={styles.admin__primary} disabled={!validWallet}>
            Show digs
          </button>
          <button
            type="button"
            className={styles.admin__secondary}
            disabled={Boolean(busy) || !validWallet}
            onClick={() => send({ action: 'reset-digger', wallet: typed }, (data) => `Refilled ${data.wallet.slice(0, 6)}…${data.wallet.slice(-4)}`)}
          >
            {busy === 'reset-digger' ? <><Spinner size={14} label="Refilling" /> Refilling…</> : 'Refill free digs and cap'}
          </button>
        </form>
      </section>
      <RoundsCard
        adminPass={adminPass}
        onWallet={(address) => {
          setWallet(address)
          setLookup(address)
        }}
      />
      <DigLog key={lookup ?? 'everyone'} adminPass={adminPass} logKey={logKey} wallet={lookup} onPage={setLogPage} onEveryone={() => setLookup(null)} />
    </>
  )
}

const money = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })

/**
 * Coco the island dog: her food bowl (the AI credit her chats spend), what they've cost, treat packs
 * sold, where pack payments go (empty: the island treasury) and what she knows, which is added to
 * her AI prompt.
 */
function CocoCard({ adminPass }) {
  const { data, error, mutate } = useSWR(DOG_KEY, adminPass.adminFetch)
  const [address, setAddress] = useState(null)
  const [notes, setNotes] = useState(null)
  const [busy, setBusy] = useState(null)
  // What she knows: the admin's typing, else what's saved
  const knowledge = notes ?? data?.knowledge ?? ''
  const knowledgeChanged = knowledge.trim() !== (data?.knowledge ?? '').trim()
  const knowledgeLong = data ? knowledge.trim().length > data.knowledgeMax : false
  // What the field shows: the admin's typing, else the saved payee
  const typed = address ?? data?.payee ?? ''
  const clean = typed.trim().toLowerCase()
  const valid = !clean || /^0x[0-9a-f]{40}$/.test(clean)
  const changed = clean !== (data?.payee ?? '')

  const send = async (body, done) => {
    setBusy(body.action)
    try {
      const response = await fetch(DOG_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(done(result.data), 'success')
      return true
    } catch (failure) {
      toast(failure.message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }
  const save = async (next) => {
    if (await send({ action: 'payee', address: next }, (saved) => (saved.payee ? 'Treat packs now pay that address' : 'Treat packs now pay the island treasury'))) setAddress(null)
  }
  const saveKnowledge = async () => {
    if (await send({ action: 'knowledge', text: knowledge }, () => 'Saved. Coco knows it within half a minute')) setNotes(null)
  }

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Coco the dog</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <div className={styles.admin__stats}>
            <div className={styles.admin__stat}>
              <strong>{money.format(data.bowl.usd)}</strong>
              <span>in her bowl (about {data.bowl.chatsLeft} chats)</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{money.format(data.spent.usd)}</strong>
              <span>spent on {data.spent.chats} AI chats</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{money.format(data.sold.usd)}</strong>
              <span>
                {data.sold.packs} treat packs from {data.sold.feeders} people
              </span>
            </div>
          </div>
          <p className={styles.admin__lead}>
            Treat pack payments go to {data.payee ? 'the address below' : data.treasury ? `the island treasury (${data.treasury})` : 'the island treasury, which isn’t set on this deployment'}. Set an
            address to send them somewhere else, such as Coco&apos;s own profile; leave it empty for the treasury. Purchases already started keep paying the address they were quoted.
          </p>
          <form
            className={styles.admin__actions}
            style={{ justifyContent: 'flex-start' }}
            onSubmit={(event) => {
              event.preventDefault()
              if (valid && changed) save(clean)
            }}
          >
            <input
              className={clsx(styles.admin__input, styles['admin__input--wallet'])}
              value={typed}
              onChange={(event) => setAddress(event.target.value)}
              placeholder={data.treasury ?? 'Payment address (0x…)'}
              aria-label="Treat pack payment address"
              spellCheck={false}
            />
            <button type="submit" className={styles.admin__primary} disabled={Boolean(busy) || !valid || !changed}>
              {busy === 'payee' ? <><Spinner size={14} label="Saving" /> Saving…</> : 'Save'}
            </button>
            {data.payee && (
              <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => save('')}>
                Use the treasury
              </button>
            )}
          </form>
          {!valid && <p className={styles.admin__error}>That isn&apos;t an address (0x and 40 hex characters).</p>}

          <h3 className={styles.admin__subheading}>What she knows</h3>
          <p className={styles.admin__lead}>
            Facts Coco can talk about, one per line: news on the island, Hup, LUKSO, events. They&apos;re added to her AI prompt and she says them in her own doggy words when they come up.
            She already knows she&apos;s a golden retriever with her own Universal Profile on LUKSO.
          </p>
          <textarea
            className={clsx(styles.admin__input, styles.admin__textarea)}
            value={knowledge}
            onChange={(event) => setNotes(event.target.value)}
            rows={6}
            placeholder={'Hup is a social app on LUKSO where people post, chat and play.\nThis weekend there is a treasure hunt on the island.'}
            aria-label="What Coco knows"
          />
          <div className={styles.admin__actions} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span className={clsx(styles.admin__muted, knowledgeLong && styles.admin__error)}>
              {knowledge.trim().length} / {data.knowledgeMax}
            </span>
            <button type="button" className={styles.admin__primary} disabled={Boolean(busy) || !knowledgeChanged || knowledgeLong} onClick={saveKnowledge}>
              {busy === 'knowledge' ? <><Spinner size={14} label="Saving" /> Saving…</> : 'Save what she knows'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/**
 * The island real estate market: the HupIslandMarket contract players pay through (seller and Hup's
 * fee in one transaction, on LUKSO). Deploy it from this wallet (which becomes its owner) or point
 * at one already deployed; then its fee and treasury, set onchain from the owner wallet, and sales
 * so far. The address is saved in the database, so buying works as soon as it's set.
 */
function MarketCard({ adminPass, config, address, chain }) {
  const { data, error, mutate } = useSWR(MARKET_KEY, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)
  const [fee, setFee] = useState(DEFAULT_MARKET_FEE)
  const [treasury, setTreasury] = useState(null)
  const [existing, setExisting] = useState('')
  const [newFee, setNewFee] = useState('')
  const [newTreasury, setNewTreasury] = useState('')
  const deployTreasury = (treasury ?? data?.treasury ?? '').trim()
  const feeBps = Math.round(Number(fee) * 100)
  const feeValid = Number.isFinite(feeBps) && feeBps >= 0 && feeBps <= 1000
  const isOwner = data?.contract && address?.toLowerCase() === data.contract.owner

  const saveAddress = async (next) => {
    const response = await fetch(MARKET_KEY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
      body: JSON.stringify({ action: 'address', address: next }),
    })
    const result = await response.json()
    if (!result.success) throw new Error(result.error || 'Could not save')
    await mutate(result.data, { revalidate: false })
  }

  const run = async (label, work, done) => {
    setBusy(label)
    try {
      await work()
      toast(done, 'success')
    } catch (failure) {
      toast(failure?.shortMessage || failure?.message || 'Something went wrong', 'error')
    } finally {
      setBusy(null)
    }
  }

  const onLukso = async () => {
    if (chain?.id !== lukso.id) await switchChain(config, { chainId: lukso.id })
  }

  const deploy = () =>
    run(
      'deploy',
      async () => {
        await onLukso()
        const hash = await deployContract(config, { abi: marketArtifact.abi, bytecode: marketArtifact.bytecode, args: [address, deployTreasury, feeBps], chainId: lukso.id })
        const receipt = await waitForTransactionReceipt(config, { chainId: lukso.id, hash })
        if (!receipt.contractAddress) throw new Error('The deploy did not create a contract')
        await saveAddress(receipt.contractAddress)
      },
      'Market deployed. Island buying is open.',
    )

  const call = (label, functionName, args, done) =>
    run(
      label,
      async () => {
        await onLukso()
        const hash = await writeContract(config, { address: data.address, abi: marketArtifact.abi, functionName, args, chainId: lukso.id })
        await waitForTransactionReceipt(config, { chainId: lukso.id, hash })
        await mutate()
      },
      done,
    )

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Island real estate</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : !data.address ? (
        <>
          <p className={styles.admin__lead}>
            Players buy islands from each other through the HupIslandMarket contract on LUKSO: it pays the seller and Hup&apos;s fee in one transaction. Listing and offers already work; buying opens once
            the contract is set. Deploying makes this wallet its owner (it alone can change the fee, at most 10%, and the treasury).
          </p>
          <div className={styles.admin__grid}>
            <label className={styles.admin__field}>
              Fee (%)
              <input className={styles.admin__input} inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} />
            </label>
            <label className={styles.admin__field}>
              Treasury (gets the fee)
              <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={treasury ?? data.treasury ?? ''} onChange={(event) => setTreasury(event.target.value)} placeholder="0x…" spellCheck={false} />
            </label>
          </div>
          <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
            <button type="button" className={styles.admin__primary} disabled={Boolean(busy) || !feeValid || !/^0x[0-9a-fA-F]{40}$/.test(deployTreasury)} onClick={deploy}>
              {busy === 'deploy' ? <><Spinner size={14} label="Deploying" /> Deploying…</> : 'Deploy on LUKSO'}
            </button>
          </div>
          {!feeValid && <p className={styles.admin__error}>The fee is between 0 and 10%.</p>}
          <form
            className={styles.admin__actions}
            style={{ justifyContent: 'flex-start' }}
            onSubmit={(event) => {
              event.preventDefault()
              run('existing', () => saveAddress(existing.trim()), 'Market contract set. Island buying is open.')
            }}
          >
            <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={existing} onChange={(event) => setExisting(event.target.value)} placeholder="Or an already deployed contract (0x…)" spellCheck={false} aria-label="Market contract" />
            <button type="submit" className={styles.admin__secondary} disabled={Boolean(busy) || !/^0x[0-9a-fA-F]{40}$/.test(existing.trim())}>
              Use it
            </button>
          </form>
        </>
      ) : (
        <>
          <div className={styles.admin__stats}>
            <div className={styles.admin__stat}>
              <strong>{data.stats.sales}</strong>
              <span>sales ({data.stats.islands} islands)</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{lyx.format(Number(formatEther(BigInt(data.stats.volumeWei))))} LYX</strong>
              <span>traded</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{data.stats.listed}</strong>
              <span>listed now</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{data.stats.signed}</strong>
              <span>signed actions kept</span>
            </div>
          </div>
          <p className={styles.admin__lead}>
            Contract {data.address}
            {data.contract
              ? ` (v${data.contract.version}): fee ${data.contract.feeBps / 100}%, paid to ${data.contract.treasury}. Owner ${data.contract.owner}${isOwner ? ' (this wallet)' : ''}.`
              : ': could not be read from LUKSO right now.'}
          </p>
          {data.contract && (
            <div className={styles.admin__grid}>
              <form
                className={styles.admin__actions}
                style={{ justifyContent: 'flex-start' }}
                onSubmit={(event) => {
                  event.preventDefault()
                  call('fee', 'setFee', [Math.round(Number(newFee) * 100)], 'Fee changed')
                }}
              >
                <input className={styles.admin__input} inputMode="decimal" value={newFee} onChange={(event) => setNewFee(event.target.value)} placeholder={`Fee % (now ${data.contract.feeBps / 100})`} aria-label="New fee in percent" />
                <button type="submit" className={styles.admin__secondary} disabled={Boolean(busy) || !isOwner || !(Number(newFee) >= 0 && Number(newFee) <= 10) || newFee === ''}>
                  {busy === 'fee' ? <Spinner size={14} label="Saving" /> : 'Set fee'}
                </button>
              </form>
              <form
                className={styles.admin__actions}
                style={{ justifyContent: 'flex-start' }}
                onSubmit={(event) => {
                  event.preventDefault()
                  call('treasury', 'setTreasury', [newTreasury.trim()], 'Treasury changed')
                }}
              >
                <input className={clsx(styles.admin__input, styles['admin__input--wallet'])} value={newTreasury} onChange={(event) => setNewTreasury(event.target.value)} placeholder="New treasury (0x…)" spellCheck={false} aria-label="New treasury" />
                <button type="submit" className={styles.admin__secondary} disabled={Boolean(busy) || !isOwner || !/^0x[0-9a-fA-F]{40}$/.test(newTreasury.trim())}>
                  {busy === 'treasury' ? <Spinner size={14} label="Saving" /> : 'Set treasury'}
                </button>
              </form>
            </div>
          )}
          {data.contract && !isOwner && <p className={styles.admin__muted}>Connect the owner wallet to change the fee or treasury.</p>}
          <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
            <button type="button" className={styles.admin__secondary} disabled={Boolean(busy)} onClick={() => run('off', () => saveAddress(''), 'Island buying is off')}>
              Turn buying off
            </button>
          </div>
        </>
      )}
    </section>
  )
}

const utcStamp = (at) => `${new Date(at).toISOString().replace('T', ' ').slice(0, 16)} UTC`

/** A time in the admin's own clock, with UTC on hover; a dash when there's none. */
function When({ at }) {
  if (!at) return <span className={styles.admin__muted}>–</span>
  return <span title={utcStamp(at)}>{dateTime.format(at)}</span>
}

/** A wallet that looks itself up in the dig log below when clicked. */
function WalletButton({ wallet, onWallet }) {
  return (
    <button type="button" className={styles.admin__who} onClick={() => onWallet(wallet)} title="Show this player's digs">
      <Profile creator={wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" hoverCard={false} />
    </button>
  )
}

/**
 * Who dug in each dig round of the past week, and who didn't: everyone who dug in a round
 * with their free, bought and chest digs, points, first and last dig and their count toward that
 * UTC day's cap; and everyone who had dug that week but not in the round, flagged when the day's
 * earlier round had already used up their cap. A click on a player opens their digs below.
 */
function RoundsCard({ adminPass, onWallet }) {
  // The round shown: null follows the one now
  const [round, setRound] = useState(null)
  const [filter, setFilter] = useState('dug')
  const { data, error } = useSWR(`${ADMIN_KEY}?rounds=${round ?? 'now'}`, adminPass.adminFetch, { refreshInterval: 30_000, keepPreviousData: true })
  const label = data ? roundLabel(data.start) : null
  const paged = usePaged(data ? (filter === 'dug' ? data.dug : data.missed) : null)

  return (
    <section className={styles.admin__card}>
      <div className={styles.admin__actions} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className={styles.admin__heading}>Rounds</h2>
        {data && (
          <select
            className={styles.admin__input}
            value={data.round}
            onChange={(event) => {
              setRound(event.target.value === data.now ? null : event.target.value)
              paged.setPage(1)
            }}
            aria-label="Round"
          >
            {data.rounds.map((entry) => (
              <option key={entry.round} value={entry.round}>
                {roundLabel(entry.start).utc} · {entry.diggers} dug, {entry.digs} digs{entry.round === data.now ? ' (now)' : ''}
              </option>
            ))}
          </select>
        )}
      </div>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <p className={styles.admin__lead}>
            {label.utc} ({label.local}). Rounds turn every {DIG_PERIOD_HOURS} hours; the {data.cap} a day cap counts the UTC day, both its rounds together. Didn&apos;t dig lists everyone who dug in the past week but not
            this round.
          </p>
          <SegmentedControl
            options={[
              { value: 'dug', label: `Dug (${data.dug.length})` },
              { value: 'missed', label: `Didn’t dig (${data.missed.length})` },
            ]}
            value={filter}
            onChange={(value) => {
              setFilter(value)
              paged.setPage(1)
            }}
            label="Show"
            size="sm"
          />
          {(filter === 'dug' ? data.dug : data.missed).length === 0 ? (
            <p className={styles.admin__lead}>{filter === 'dug' ? 'Nobody dug this round.' : 'Everyone who dug this week dug this round.'}</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                {filter === 'dug' ? (
                  <>
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Digs</th>
                        <th>Free</th>
                        <th>Bought</th>
                        <th>Chests</th>
                        <th>Points</th>
                        <th>First</th>
                        <th>Last</th>
                        <th>That UTC day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.rows.map((row) => (
                        <tr key={row.wallet}>
                          <td>
                            <WalletButton wallet={row.wallet} onWallet={onWallet} />
                          </td>
                          <td>{row.digs}</td>
                          <td className={styles.admin__muted}>{row.free}</td>
                          <td className={styles.admin__muted}>{row.bought}</td>
                          <td className={styles.admin__muted}>{row.chests}</td>
                          <td className={styles.admin__muted}>{row.points}</td>
                          <td>
                            <When at={row.firstAt} />
                          </td>
                          <td>
                            <When at={row.lastAt} />
                          </td>
                          <td>
                            {row.dayDigs}/{data.cap}
                            {row.dayDigs >= data.cap && <span className={clsx(styles.admin__chip, styles['admin__chip--limit'])}>at limit</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                ) : (
                  <>
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Why</th>
                        <th>Last dug before</th>
                        <th>Last dug</th>
                        <th>That UTC day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.rows.map((row) => (
                        <tr key={row.wallet}>
                          <td>
                            <WalletButton wallet={row.wallet} onWallet={onWallet} />
                          </td>
                          <td>{row.capped ? <span className={clsx(styles.admin__chip, styles['admin__chip--limit'])}>Daily limit from the earlier round</span> : <span className={styles.admin__muted}>Didn&apos;t dig</span>}</td>
                          <td>
                            <When at={row.beforeAt} />
                          </td>
                          <td>
                            <When at={row.lastAt} />
                          </td>
                          <td>
                            {row.dayDigs}/{data.cap}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          )}
          <Pagination page={paged.page} pages={paged.pages} onChange={paged.setPage} label="Players" className={styles.admin__pages} />
        </>
      )}
    </section>
  )
}

const utcDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** 'YYYYMMDD' (a UTC day) as "Dec 6". */
const dayLabel = (date) => utcDay.format(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8))))

/**
 * The dig log: everyone's latest 100 digs, or one wallet's counts (what the island shows them now,
 * when their free digs were last spent, two weeks of daily totals) and their last 200 digs. Times
 * are local, with UTC on hover; rounds are the dig periods ('YYYYMMDD-0' from 00:00 UTC, then one
 * every DIG_PERIOD_HOURS). Digs from before the log was kept show no free or bought, shovel or coin amount.
 */
function DigLog({ adminPass, logKey, wallet, onPage, onEveryone }) {
  const { data, error } = useSWR(logKey, adminPass.adminFetch, { refreshInterval: 15_000, keepPreviousData: true })
  const me = data?.me
  // One wallet's 200 digs page here; everyone's come a page at a time from the server
  const walletPage = usePaged(wallet ? data?.entries : null, 50)
  const entries = wallet ? walletPage.rows : (data?.entries ?? [])
  const shovel = me ? SHOVELS[me.level] : null

  return (
    <section className={styles.admin__card}>
      <div className={styles.admin__actions} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className={styles.admin__heading}>{wallet ? 'Digs for' : `Latest digs${data?.total ? ` (${data.total})` : ''}`}</h2>
        {wallet && (
          <>
            <span className={styles['admin__log-wallet']}>
              <Profile creator={wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
              <code className={styles.admin__muted}>{wallet}</code>
            </span>
            <button type="button" className={styles.admin__secondary} onClick={onEveryone}>
              Show everyone
            </button>
          </>
        )}
      </div>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          {wallet && me && (
            <>
              {!data.known && <p className={styles.admin__lead}>This wallet has never started a dig.</p>}
              <div className={styles.admin__stats}>
                <div className={styles.admin__stat}>
                  <strong>{data.lastAt ? dateTime.format(data.lastAt) : 'Never'}</strong>
                  <span>last dug</span>
                  <small>{data.lastAt ? `${utcStamp(data.lastAt)}, round ${data.lastRound}` : 'no digs logged'}</small>
                </div>
                <div className={styles.admin__stat}>
                  <strong>
                    {me.free} of {me.daily}
                  </strong>
                  <span>free digs left this round ({data.period})</span>
                  <small>{data.freeDay ? `last spent in ${data.freeDay}, ${data.freeUsed} used there` : 'never spent'}</small>
                </div>
                <div className={styles.admin__stat}>
                  <strong>{me.shovels}</strong>
                  <span>bought digs</span>
                </div>
                <div className={styles.admin__stat}>
                  <strong>
                    {me.dugToday} of {me.cap}
                  </strong>
                  <span>dug today (UTC)</span>
                  <small>
                    {me.dugToday >= me.cap
                      ? `at the daily limit: free and bought digs wait until 00:00 UTC (${dateTime.format(Math.ceil(data.nextFreeAt / 86_400_000) * 86_400_000)})`
                      : `${me.cap - me.dugToday} more allowed today`}
                  </small>
                </div>
                <div className={styles.admin__stat}>
                  <strong>{shovel ? `${shovel.emoji} ${shovel.name}` : '–'}</strong>
                  <span>shovel</span>
                  <small>{me.privateSpots.length ? `owns an island: ${me.privateSpots.length} private spots this round` : 'owns no island'}</small>
                </div>
                <div className={styles.admin__stat}>
                  <strong>{dateTime.format(data.nextFreeAt)}</strong>
                  <span>next free digs</span>
                </div>
              </div>
              {data.days.length > 0 && (
                <p className={styles.admin__lead}>
                  Digs per UTC day: {data.days.map((day) => `${dayLabel(day.date)} ${day.digs}`).join(' · ')}
                </p>
              )}
              {data.rounds?.length > 0 && (
                <div className={styles['admin__table-wrap']}>
                  <table className={styles.admin__table}>
                    <thead>
                      <tr>
                        <th>Round</th>
                        <th>Digs</th>
                        <th>Free</th>
                        <th>Bought</th>
                        <th>Chests</th>
                        <th>First</th>
                        <th>Last</th>
                        <th>That UTC day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rounds.map((entry) => {
                        const label = roundLabel(entry.start)
                        return (
                          <tr key={entry.round} className={clsx(!entry.digs && styles['admin__row--quiet'])}>
                            <td title={label.local}>
                              {label.utc}
                              {entry.round === data.period && <span className={styles.admin__chip}>now</span>}
                            </td>
                            <td>{entry.digs || '–'}</td>
                            <td className={styles.admin__muted}>{entry.free || '–'}</td>
                            <td className={styles.admin__muted}>{entry.bought || '–'}</td>
                            <td className={styles.admin__muted}>{entry.chests || '–'}</td>
                            <td>
                              <When at={entry.firstAt} />
                            </td>
                            <td>
                              <When at={entry.lastAt} />
                            </td>
                            <td>
                              {entry.dayDigs}/{me.cap}
                              {entry.dayDigs >= me.cap && <span className={clsx(styles.admin__chip, styles['admin__chip--limit'])}>at limit</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          {!entries.length ? (
            <p className={styles.admin__lead}>No digs yet.</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                <thead>
                  <tr>
                    <th>When</th>
                    {!wallet && <th>Wallet</th>}
                    <th>Round</th>
                    <th>Where</th>
                    <th>Dig</th>
                    <th>Shovel</th>
                    <th>Found</th>
                    <th>Points</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const used = digShovel(entry)
                    return (
                      <tr key={entry.id}>
                        <td title={new Date(entry.at).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'}>{dateTime.format(entry.at)}</td>
                        {!wallet && (
                          <td>
                            <Profile creator={entry.wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
                          </td>
                        )}
                        <td className={styles.admin__muted}>{entry.day}</td>
                        <td>{digPlace(entry)}</td>
                        <td className={styles.admin__muted}>{digPaid(entry) ?? '–'}</td>
                        <td className={styles.admin__muted}>{used ? `${used.emoji} ${used.name}` : '–'}</td>
                        <td>{digHaul(entry).map((part) => `${part.emoji === COIN_GLYPH ? '🪙' : part.emoji === PEARL_GLYPH ? '🦪' : part.emoji} ${part.text}`).join(', ') || '–'}</td>
                        <td className={styles.admin__muted}>{entry.points ?? '–'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {wallet ? (
            <Pagination page={walletPage.page} pages={walletPage.pages} onChange={walletPage.setPage} label="Digs" className={styles.admin__pages} />
          ) : (
            data.pages > 1 && <Pagination page={data.page} pages={data.pages} onChange={onPage} label="Digs" className={styles.admin__pages} />
          )}
        </>
      )}
    </section>
  )
}

/**
 * Who owns the mini islands: one row per owner, most islands first, with each island's number,
 * sign, tier and how many things stand on it, what their islands list at and when they bought.
 * The filter matches a wallet, an island number or a sign.
 */
function OwnersCard({ adminPass }) {
  const { data, error } = useSWR(`${ADMIN_KEY}?owners=1`, adminPass.adminFetch, { refreshInterval: 60_000 })
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase().replace(/^#/, '')
  const matches = (owner) =>
    !term || owner.wallet.includes(term) || owner.plots.some((plot) => String(plot.id) === term || plot.name.toLowerCase().includes(term))
  const shown = data?.owners.filter(matches)
  const paged = usePaged(shown)
  const total = shown?.length ?? 0

  return (
    <section className={styles.admin__card}>
      <div className={styles.admin__actions} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className={styles.admin__heading}>Island owners</h2>
        <input
          className={clsx(styles.admin__input, styles['admin__input--wallet'])}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            paged.setPage(1)
          }}
          placeholder="Wallet, island # or name"
          aria-label="Filter owners"
          spellCheck={false}
        />
      </div>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <div className={styles.admin__stats}>
            <div className={styles.admin__stat}>
              <strong>
                {data.sold} of {data.total}
              </strong>
              <span>islands sold</span>
            </div>
            <div className={styles.admin__stat}>
              <strong>{data.owners.length}</strong>
              <span>owners</span>
            </div>
          </div>
          {!total ? (
            <p className={styles.admin__lead}>{data.owners.length ? 'No owner matches that.' : 'No islands sold yet.'}</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                <thead>
                  <tr>
                    <th>Owner</th>
                    <th>Islands (sign · tier · things placed)</th>
                    <th>Listed at</th>
                    <th>First bought</th>
                    <th>Last bought</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.rows.map((owner) => (
                    <tr key={owner.wallet}>
                      <td>
                        <span className={styles['admin__log-wallet']}>
                          <Profile creator={owner.wallet} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />
                          <code className={styles.admin__muted} title={owner.wallet}>
                            {owner.wallet.slice(0, 6)}…{owner.wallet.slice(-4)}
                          </code>
                        </span>
                      </td>
                      <td>
                        {owner.plots.map((plot) => (
                          <div key={plot.id} title={`Bought ${utcStamp(plot.acquiredAt)}${plot.decoratedAt ? `, decorated ${utcStamp(plot.decoratedAt)}` : ''}`}>
                            <strong>#{plot.id}</strong> {plot.name || <span className={styles.admin__muted}>no sign</span>}
                            <span className={styles.admin__muted}>
                              {' '}
                              · {PLOT_TIERS[plot.tier]?.name ?? 'Island'} · {plot.objects}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td className={styles.admin__muted}>{usd.format(owner.valueUsd)}</td>
                      <td>
                        <When at={owner.firstAt} />
                      </td>
                      <td>
                        <When at={owner.lastAt} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={paged.page} pages={paged.pages} onChange={paged.setPage} label="Owners" className={styles.admin__pages} />
        </>
      )}
    </section>
  )
}

/** Saves a season's proof as a CSV: one row per golden piece found, with UTC times. */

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
