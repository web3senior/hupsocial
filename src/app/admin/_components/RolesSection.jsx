'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { useConnection, useSignMessage } from 'wagmi'
import Profile from '@/components/Profile'
import { PageLoader } from '@/components/Loading'
import { profileFallbackFromRow } from '@/hooks/useProfile'
import { formatRelativeTime } from '@/lib/collectionAuditFormat'
import { isRole, PERMISSIONS, ROLES, roleMessage } from '@/lib/roles'
import styles from '../page.module.scss'

import { formatUnits } from 'viem'
import { resolveChain } from '@/lib/chains'
import { patronDollars } from '@/lib/patrons'
import PatronGoal from './PatronGoal'
import PatronReceipt from './PatronReceipt'
import PatronUpdates from './PatronUpdates'

export default function RolesSection() {
  const [role, setRole] = useState('patron')
  const [recipient, setRecipient] = useState('')
  const [review, setReview] = useState(null)
  const [editing, setEditing] = useState(null)

  // The ledger needs a fresh signature to reload, so a saved receipt is updated in place.
  const applyCredit = ({ networkId, txHash, wallet, cents }) =>
    setReview((current) => current && {
      ...current,
      payments: current.payments.map((row) =>
        Number(row.network_id) === networkId && row.tx_hash === txHash.toLowerCase()
          ? { ...row, wallet, usd_cents: cents, total: row.wallet === wallet ? row.total : null }
          : row),
    })

  return (
    <section className={styles['admin-contracts__section']}>
      <h2>Badges &amp; Patrons</h2>
      <p>Blue comes from <Link href="/admin/premium">Premium</Link>. Other checkmarks are assigned here.</p>
      <PatronGoal />
      <PatronUpdates />
      <PatronReceipt key={editing?.clicked ?? 'new'} receipt={editing} onSaved={applyCredit} onClose={() => setEditing(null)} />
      <select
        aria-label="Badge to manage"
        className={styles['admin-contracts__input']}
        value={role}
        onChange={(event) => {
          setRecipient('')
          setRole(event.target.value)
        }}
      >
        {Object.entries(ROLES).map(([id, item]) => (
          <option key={id} value={id}>{item.color} — {item.label}</option>
        ))}
      </select>
      <RoleEditor key={role + recipient} role={role} recipient={recipient} onReview={setReview} />
      {review && (
        <div className={styles['admin-contracts__card']}>
          <h3>Contribution receipts · latest 200</h3>
          <p>Check the incoming transfer in the treasury before granting gold, especially for smart account transfers.</p>
          {!review.payments.length && <p>No contributions yet.</p>}
          {review.payments.map((row) => {
            const chain = resolveChain(Number(row.network_id))
            const amount = (wei) => formatUnits(BigInt(wei), chain.nativeCurrency.decimals) + ' ' + chain.nativeCurrency.symbol
            return (
              <div key={row.network_id + row.tx_hash} className={styles['admin-contracts__edit-form']}>
                <Profile creator={row.wallet} variant="fullWithoutTime" />
                <p>{amount(row.amount_wei)} · {chain.name} · {new Date(row.paid_at * 1000).toLocaleString()}</p>
                {row.usd_cents != null && <p>Contribution value {patronDollars(Number(row.usd_cents))}</p>}
                {row.total != null && <p>Total on this network {amount(row.total)}</p>}
                <small>{row.wallet}<br />{row.tx_hash}</small>
                <button
                  className={styles['admin-contracts__button']}
                  onClick={() => {
                    setRole('patron')
                    setRecipient(row.wallet)
                    document.getElementById('role-wallet')?.scrollIntoView({ block: 'center' })
                  }}
                >Review for gold</button>
                <button
                  className={styles['admin-contracts__button']}
                  onClick={() => {
                    setEditing({ ...row, clicked: Date.now() })
                    document.getElementById('patron-receipt')?.scrollIntoView({ block: 'center' })
                  }}
                >Edit</button>
              </div>
            )
          })}
          <h3>Recent badge changes</h3>
          {review.history.map((row) => (
            <p key={row.id}>{new Date(row.changed_at).toLocaleString()} · {row.operation} · {row.role_id} · {row.wallet}</p>
          ))}
        </div>
      )}
    </section>
  )
}

/**
 * Gives one role, or one permission, and lists who has it.
 * @param {string} props.role
 * @param {string} [props.recipient] Fills in the wallet.
 * @param {(ledger: object) => void} [props.onReview] Offers the contribution ledger beside it.
 */
export function RoleEditor({ role: ROLE, recipient = '', onReview }) {
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()

  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [wallet, setWallet] = useState(recipient)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null)

  // A permission is kept like a role, but nobody sees it on a profile
  const isMark = isRole(ROLE)
  const { label, description } = isMark ? ROLES[ROLE] : PERMISSIONS[ROLE]

  const read = useCallback(
    () =>
      fetch(`/api/v1/admin/roles?role=${ROLE}`, { cache: 'no-store' })
        .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
        .then(({ ok, json }) => {
          if (!ok || !json.success) throw new Error(json.error || 'Could not read role holders')
          setState(json.data)
          setError(null)
        })
        .catch((err) => setError(err.message))
        .finally(() => setLoading(false)),
    [ROLE],
  )

  useEffect(() => {
    read()
  }, [read])

  /**
   * Signs and sends one grant or revoke. `target` is sent exactly as signed — the server checks the
   * signature against it before resolving a handle to a wallet.
   */
  const submit = async (action, target) => {
    setBusy(`${action}:${target}`)
    setResult(null)

    try {
      const nonceRes = await fetch('/api/v1/auth/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet_address: address }),
      })
      const { nonce } = await nonceRes.json()
      if (!nonce) throw new Error('Could not get a nonce')

      const signature = await signMessageAsync({ message: roleMessage({ action, wallet: target, role: ROLE, nonce }) })

      const res = await fetch('/api/v1/admin/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, wallet: target, role: ROLE, note: action === 'grant' ? note : undefined, signature, nonce, chainId }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not update the role')

      if (action === 'review') {
        onReview(json.data)
        return
      }

      const done = { grant: `${label} given to`, revoke: `${label} taken from`, decline: 'Application declined for' }[action]
      setResult({ ok: true, text: `${done} ${json.data.wallet}.` })
      if (action === 'grant') {
        setWallet('')
        setNote('')
      }
      read()
    } catch (err) {
      setResult({ ok: false, text: err.shortMessage || err.message || 'Could not update the role' })
    } finally {
      setBusy(null)
    }
  }

  const target = wallet.trim()

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>{label}</h2>
        <p className={styles['admin-contracts__subtitle']}>
          {description}.{isMark && ' Changes appear on the next profile load.'}
        </p>
        {error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{error}</div>}
      </header>

      {loading && !state ? (
        <PageLoader />
      ) : state && !state.migrated ? (
        <p className={styles['admin-contracts__empty']}>
          This database has no roles table yet. Run <code>cidex/scripts/add-user-roles.sql</code> first.
        </p>
      ) : state ? (
        <>
          <div className={styles['admin-contracts__edit-form']}>
            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="role-wallet">
                Wallet or @handle
              </label>
              <input
                id="role-wallet"
                type="text"
                className={styles['admin-contracts__input']}
                value={wallet}
                onChange={(event) => setWallet(event.target.value)}
                placeholder="0x… or @bouzu"
                disabled={busy !== null}
              />
            </div>
            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="role-note">
                Note (optional, only admins see it)
              </label>
              <input
                id="role-note"
                type="text"
                className={styles['admin-contracts__input']}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Internal note"
                maxLength={255}
                disabled={busy !== null}
              />
            </div>
            <div className={styles['admin-contracts__actions']}>
              <button
                type="button"
                className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}
                onClick={() => submit('grant', target)}
                disabled={!target || !address || busy !== null}
              >
                {busy === `grant:${target}` ? 'Signing…' : `Give ${label}`}
              </button>
              {onReview && (
                <button
                  type="button"
                  className={styles['admin-contracts__button']}
                  disabled={!address || busy !== null}
                  onClick={() => submit('review', address)}
                >View contributions and history</button>
              )}
            </div>
            {result && (
              <div
                className={clsx(
                  styles['admin-contracts__validation'],
                  result.ok ? styles['admin-contracts__validation--success'] : styles['admin-contracts__validation--error'],
                )}
              >
                {result.text}
              </div>
            )}
          </div>

          <div className={styles['admin-contracts__card']}>
            <div className={styles['admin-contracts__card-header']}>
              <h3 className={styles['admin-contracts__card-title']}>Current holders</h3>
              <span className={styles['admin-contracts__badge']}>{state.holders.length}</span>
            </div>

            {state.holders.length === 0 ? (
              <p className={styles['admin-contracts__empty']}>{isMark ? 'Nobody has the mark yet.' : 'Nobody yet.'}</p>
            ) : (
              <ul className={styles['admin-contracts__list']}>
                {state.holders.map((holder) => (
                  <li key={holder.wallet_address} className={clsx(styles['admin-contracts__list-row'], styles['admin-contracts__list-row--wraps'])}>
                    <Profile
                      creator={holder.wallet_address}
                      directoryRoles={[ROLE]}
                      variant="fullWithoutTime"
                      size={32}
                      hoverCard={false}
                      fallback={profileFallbackFromRow(holder)}
                    />
                    <span className={styles['admin-contracts__detail-label']} title={holder.note ?? undefined}>
                      {holder.note ? `${holder.note} · ` : ''}
                      {formatRelativeTime(holder.grantedAt) ?? '—'}
                    </span>
                    <button
                      type="button"
                      className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--secondary'])}
                      onClick={() => submit('revoke', holder.wallet_address)}
                      disabled={!address || busy !== null}
                    >
                      {busy === `revoke:${holder.wallet_address}` ? 'Signing…' : 'Revoke'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  )
}
