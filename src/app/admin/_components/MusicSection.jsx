'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { PageLoader, Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import { modelById, MUSIC_DOORS, MUSIC_LIMITS, SONG_MODELS, SONG_PRICE_MAX, SONG_PRICE_MIN } from '@/config/music'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import { formatRelativeTime } from '@/lib/collectionAuditFormat'
import styles from '../page.module.scss'

const ENDPOINT = '/api/v1/admin/music'
const countFormat = new Intl.NumberFormat('en')
const moneyFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })

// What a song costs Hup at most
const DEAREST_USD = Math.max(...SONG_MODELS.map(({ costUsd }) => costUsd))

const NUMBERS = [
  { name: 'total', label: 'Songs a day for all of Hup', hint: (count) => `So making them never costs Hup more than ${moneyFormat.format(count * DEAREST_USD)} a day. 0 stops the sale.` },
  { name: 'uploads', label: 'Uploaded songs for each person', hint: 'They cost Hup no money, only storage. 0 turns uploading off.' },
]
// One for each music model
const PRICES = SONG_MODELS.map(({ id, name, costUsd }) => ({
  id,
  name: `price-${id}`,
  label: `Price of a song${SONG_MODELS.length > 1 ? ` with ${name}` : ''}, in dollars`,
  hint: `It costs Hup ${moneyFormat.format(costUsd)}, and about a cent for the words.`,
}))
const STATUS = { making: 'Being made', ready: 'Ready', published: 'Published', failed: 'Failed', hidden: 'Taken down' }

const isCount = (text, most) => /^\d+$/.test(text) && Number(text) <= most
const isPrice = (text) => /^\d+(\.\d{1,2})?$/.test(text) && Number(text) >= SONG_PRICE_MIN && Number(text) <= SONG_PRICE_MAX

/** The settings as the form has them, all text. */
const formOf = ({ door, prices, ...counts }) => ({
  door,
  ...Object.fromEntries(Object.entries(counts).map(([name, value]) => [name, String(value)])),
  ...Object.fromEntries(PRICES.map(({ id, name }) => [name, prices[id].toFixed(2)])),
})

/**
 * Who can make and upload songs, how many, and what they have cost and brought in.
 * @param {{ adminFetch: (url: string) => Promise<any>, pass: object|null }} props
 */
export default function MusicSection({ adminFetch, pass }) {
  const [overview, setOverview] = useState(null)
  const [draft, setDraft] = useState({})
  const [isSaving, setIsSaving] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [invalid, setInvalid] = useState({})
  const [error, setError] = useState(null)

  useEffect(() => {
    adminFetch(ENDPOINT)
      .then(setOverview)
      .catch((err) => setError(err.message))
  }, [adminFetch])

  const form = overview && { ...formOf(overview.settings), ...draft }
  const set = (name, value) => {
    setDraft((now) => ({ ...now, [name]: value }))
    setInvalid({})
    setIsSaved(false)
  }

  const save = async (event) => {
    event.preventDefault()
    if (isSaving) return
    setIsSaved(false)
    setError(null)
    const wrong = [
      ...PRICES.filter(({ name }) => !isPrice(form[name])).map(({ name }) => ({ name, problem: `Use a price from ${moneyFormat.format(SONG_PRICE_MIN)} to ${moneyFormat.format(SONG_PRICE_MAX)}, like 0.25.` })),
      ...NUMBERS.filter(({ name }) => !isCount(form[name], MUSIC_LIMITS[name])).map(({ name }) => ({ name, problem: `Use a whole number from 0 to ${countFormat.format(MUSIC_LIMITS[name])}.` })),
    ]
    setInvalid(Object.fromEntries(wrong.map(({ name, problem }) => [name, problem])))
    if (wrong.length) {
      event.currentTarget.elements[wrong[0].name].focus()
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(pass) },
        body: JSON.stringify({
          door: form.door,
          ...Object.fromEntries(NUMBERS.map(({ name }) => [name, Number(form[name])])),
          prices: Object.fromEntries(PRICES.map(({ id, name }) => [id, Number(form[name])])),
        }),
      })
      const json = await response.json()
      if (!response.ok || !json.success) throw new Error(json.error || 'Could not save the music settings')
      setOverview(json.data)
      setDraft({})
      setIsSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setIsSaving(false)
    }
  }

  const madeIn = (span) => `${countFormat.format(overview.made[span].count)} · ${moneyFormat.format(overview.made[span].usd)}`
  const hintOf = (name, hint = `Up to ${MUSIC_LIMITS[name]}.`) =>
    invalid[name] ?? (typeof hint === 'string' ? hint : isCount(form[name], MUSIC_LIMITS[name]) && hint(Number(form[name])))

  return (
    <section className={styles['admin-contracts__section']}>
      <header className={styles['admin-contracts__header']}>
        <h2 className={styles['admin-contracts__title']}>Music</h2>
        <p className={styles['admin-contracts__subtitle']}>
          Who can make songs with AI and upload their own, and what a song costs them. Whoever makes one pays for it first, you too.
          Uploading is free, and everyone can listen, whatever is set here.
        </p>
      </header>

      {!overview && !error && <PageLoader />}

      {overview && (
        <>
          {!overview.ready && (
            <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--warning'])}>
              This server cannot make songs. Set AIMLAPI_API_KEY.
            </div>
          )}
          {!overview.songsAreOnSale && (
            <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--warning'])}>
              Songs and featured spots cannot be paid for. Set MUSIC_TREASURY_ADDRESS, the wallet they are paid to.
            </div>
          )}

          <form className={styles['admin-contracts__card']} onSubmit={save} noValidate>
            <div className={styles['admin-contracts__details']}>
              {[
                { label: SONG_MODELS.length === 1 ? 'Music model' : 'Music models', value: SONG_MODELS.map(({ name, maker, costUsd }) => `${name} by ${maker}, costs Hup ${moneyFormat.format(costUsd)} a song`).join(' · ') },
                { label: 'Songs sold', value: `${countFormat.format(overview.counts.sold)} · ${moneyFormat.format(overview.counts.soldUsd)} · ${countFormat.format(overview.counts.waiting)} paid and not made yet` },
                { label: 'Made today', value: `${madeIn('today')} · up to ${countFormat.format(overview.settings.total)} a day` },
                { label: 'Made in the last 30 days', value: madeIn('month') },
                { label: 'Made ever', value: madeIn('ever') },
                { label: 'Uploaded', value: countFormat.format(overview.counts.uploads) },
                { label: 'On Hup now', value: `${countFormat.format(overview.counts.artists)} artists, ${countFormat.format(overview.counts.published)} songs, ${countFormat.format(overview.counts.plays)} plays` },
                { label: 'Featured spots', value: `${countFormat.format(overview.counts.spots)} sold · ${moneyFormat.format(overview.counts.spotsUsd)} · ${countFormat.format(overview.counts.spotsNow)} running now` },
                { label: 'Tips for artists', value: `${countFormat.format(overview.counts.tips)} · about ${moneyFormat.format(overview.counts.tipsUsd)}, all of it theirs` },
              ].map(({ label, value }) => (
                <div key={label} className={styles['admin-contracts__detail-row']}>
                  <span className={styles['admin-contracts__detail-label']}>{label}</span>
                  <div className={styles['admin-contracts__detail-value']}>{value}</div>
                </div>
              ))}
            </div>

            <div className={styles['admin-contracts__input-group']}>
              <label className={styles['admin-contracts__detail-label']} htmlFor="admin-music-door">
                Who can make and upload songs
              </label>
              <select id="admin-music-door" className={styles['admin-contracts__input']} value={form.door} onChange={(event) => set('door', event.target.value)}>
                {MUSIC_DOORS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {[...PRICES, ...NUMBERS].map(({ name, label, hint }) => (
              <div key={name} className={styles['admin-contracts__input-group']}>
                <label className={styles['admin-contracts__detail-label']} htmlFor={`admin-music-${name}`}>
                  {label}
                </label>
                <input
                  id={`admin-music-${name}`}
                  name={name}
                  className={styles['admin-contracts__input']}
                  inputMode={name in MUSIC_LIMITS ? 'numeric' : 'decimal'}
                  autoComplete="off"
                  aria-invalid={invalid[name] ? true : undefined}
                  aria-describedby={`admin-music-${name}-hint`}
                  value={form[name]}
                  onChange={(event) => set(name, event.target.value.trim())}
                />
                <span id={`admin-music-${name}-hint`} className={styles['admin-contracts__hint']}>
                  {hintOf(name, hint)}
                </span>
              </div>
            ))}

            <div className={styles['admin-contracts__actions']}>
              <button type="submit" disabled={isSaving} className={clsx(styles['admin-contracts__button'], styles['admin-contracts__button--primary'])}>
                {isSaving ? <Spinner size={14} label="Saving" /> : 'Save'}
              </button>
            </div>
          </form>

          {overview.latest.length > 0 && (
            <div className={styles['admin-contracts__card']}>
              <h3 className={styles['admin-contracts__detail-label']}>Latest songs</h3>
              <ul className={styles['admin-contracts__list']}>
                {overview.latest.map((song) => (
                  <li key={song.id} className={clsx(styles['admin-contracts__list-row'], styles['admin-contracts__list-row--stacked'])}>
                    <div className={styles['admin-contracts__entry-head']}>
                      <strong>{song.href ? <Link href={song.href}>{song.title}</Link> : song.title}</strong>
                      <span className={styles['admin-contracts__detail-label']}>{song.artist}</span>
                      <span className={styles['admin-contracts__badge']}>{STATUS[song.status] ?? song.status}</span>
                      <span className={styles['admin-contracts__detail-label']}>{modelById(song.model)?.name ?? 'Uploaded'}</span>
                      <span className={styles['admin-contracts__detail-label']}>{formatRelativeTime(new Date(song.createdAt * 1000)) ?? '—'}</span>
                    </div>
                    {song.problem && <p className={styles['admin-contracts__entry-body']}>{song.problem}</p>}
                    <Profile creator={song.owner} variant="fullWithoutTime" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div role="status">
        {error && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--error'])}>{error}</div>}
        {isSaved && <div className={clsx(styles['admin-contracts__validation'], styles['admin-contracts__validation--success'])}>Saved. It counts from now on.</div>}
      </div>
    </section>
  )
}
