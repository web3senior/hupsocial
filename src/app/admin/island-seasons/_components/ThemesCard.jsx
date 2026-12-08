'use client'

/**
 * @file app/admin/island-seasons/_components/ThemesCard.jsx
 * @description Hup Island's seasons and holidays for the admin (lib/islandThemes.js): how the
 * island looks between two dates, put together from config/islandThemes.js's blocks (weather,
 * snow, a tint, set pieces, a greeting). A preset fills the form with a usual look and its usual
 * dates; everything stays editable, and a theme can be previewed on the island before it starts
 * (/islands?theme=<id>). While two overlap, the one that starts later shows.
 */

import { useState } from 'react'
import useSWR from 'swr'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { GREETING_MAX, PIECES, PLAIN_THEME, PRESETS, WEATHER, normalizeThemeConfig, presetWindow } from '@/config/islandThemes'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const THEMES_KEY = '/api/v1/admin/island-themes'
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })
const STATE = { showing: 'Showing now', upcoming: 'Upcoming', over: 'Over', hidden: 'Hidden by a later one' }

/** A datetime-local value for a time in ms. */
const localInput = (ms) => {
  const date = new Date(ms)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** The form for a preset: its name, settings and next window. */
const fromPreset = (id) => {
  const preset = PRESETS[id]
  const window = presetWindow(id)
  return { id: null, preset: id, name: preset?.name ?? '', startsAt: localInput(window.start), endsAt: localInput(window.end), config: normalizeThemeConfig(preset?.config ?? PLAIN_THEME) }
}

/** What a theme does, in a line. */
const summary = (config) =>
  [
    config.weather !== 'none' && `${WEATHER[config.weather].label.toLowerCase()} ${percent.format(config.weatherAmount)}`,
    config.snowCover > 0 && `snow cover ${percent.format(config.snowCover)}`,
    config.tintAmount > 0 && `tint ${config.tint} ${percent.format(config.tintAmount)}`,
    ...config.pieces.map((piece) => PIECES[piece].label.toLowerCase()),
  ]
    .filter(Boolean)
    .join(' · ') || 'the island’s own look'

/** @param {{ adminPass: object }} props */
export default function ThemesCard({ adminPass }) {
  const { data, error, mutate } = useSWR(THEMES_KEY, adminPass.adminFetch)
  const [form, setForm] = useState(() => fromPreset('christmas'))
  const [busy, setBusy] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const setConfig = (key, value) => setForm((current) => ({ ...current, config: { ...current.config, [key]: value } }))
  const field = (key) => ({ value: form[key], onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })) })

  const post = async (label, body, done) => {
    setBusy(label)
    try {
      const response = await fetch(THEMES_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(done, 'success')
      return true
    } catch (failure) {
      toast(failure.message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  const save = async (event) => {
    event.preventDefault()
    const saved = await post(
      'save',
      { action: 'save', id: form.id, name: form.name, preset: form.preset, startsAt: new Date(form.startsAt).getTime(), endsAt: new Date(form.endsAt).getTime(), config: form.config },
      form.id ? `${form.name} updated` : `${form.name} scheduled`,
    )
    if (saved) setForm(fromPreset(form.preset || 'christmas'))
  }

  const edit = (theme) => {
    setForm({ id: theme.id, preset: theme.preset ?? '', name: theme.name, startsAt: localInput(theme.startsAt), endsAt: localInput(theme.endsAt), config: theme.config })
    document.getElementById('island-theme-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const { config } = form

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Seasons and holidays</h2>
      <p className={styles.admin__lead}>
        How the island looks between two dates: weather, snow on the ground and trees, a tint over the light, set pieces like the Christmas tree, and a greeting each visitor sees once. Start from a preset or from scratch; nothing here needs code. Preview a theme on the island before it starts. While two overlap, the one that starts later shows.
      </p>

      <form id="island-theme-form" onSubmit={save}>
        <h3 className={styles.admin__subheading}>{form.id ? `Edit ${form.name}` : 'Schedule a theme'}</h3>
        <div className={styles.admin__grid}>
          <label className={styles.admin__field}>
            <span>Start from</span>
            <select
              className={styles.admin__input}
              value={form.preset}
              onChange={(event) => setForm((current) => (event.target.value ? { ...fromPreset(event.target.value), id: current.id } : { ...current, preset: '' }))}
            >
              <option value="">Blank (keep what&apos;s here)</option>
              {Object.entries(PRESETS).map(([id, preset]) => (
                <option key={id} value={id}>
                  {preset.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.admin__field}>
            <span>Name</span>
            <input className={styles.admin__input} {...field('name')} required maxLength={64} />
          </label>
          <label className={styles.admin__field}>
            <span>Starts</span>
            <input className={styles.admin__input} type="datetime-local" {...field('startsAt')} required />
          </label>
          <label className={styles.admin__field}>
            <span>Ends</span>
            <input className={styles.admin__input} type="datetime-local" {...field('endsAt')} required />
          </label>
          <label className={styles.admin__field}>
            <span>Weather</span>
            <select className={styles.admin__input} value={config.weather} onChange={(event) => setConfig('weather', event.target.value)}>
              {Object.entries(WEATHER).map(([id, weather]) => (
                <option key={id} value={id}>
                  {weather.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.admin__field}>
            <span>How much falls: {percent.format(config.weatherAmount)}</span>
            <input type="range" min="0" max="1" step="0.05" value={config.weatherAmount} onChange={(event) => setConfig('weatherAmount', Number(event.target.value))} disabled={config.weather === 'none'} />
          </label>
          <label className={styles.admin__field}>
            <span>Snow on the ground and trees: {percent.format(config.snowCover)}</span>
            <input type="range" min="0" max="1" step="0.05" value={config.snowCover} onChange={(event) => setConfig('snowCover', Number(event.target.value))} />
          </label>
          <label className={styles.admin__field}>
            <span>Tint colour</span>
            <input className={styles.admin__input} type="color" value={config.tint} onChange={(event) => setConfig('tint', event.target.value)} />
          </label>
          <label className={styles.admin__field}>
            <span>Tint strength: {percent.format(config.tintAmount)}</span>
            <input type="range" min="0" max="0.5" step="0.02" value={config.tintAmount} onChange={(event) => setConfig('tintAmount', Number(event.target.value))} />
          </label>
          <label className={styles.admin__field}>
            <span>Greeting (shown once to each visitor)</span>
            <input className={styles.admin__input} value={config.greeting} onChange={(event) => setConfig('greeting', event.target.value)} maxLength={GREETING_MAX} placeholder="🎄 Merry Christmas from Hup Island!" />
          </label>
        </div>
        <fieldset className={styles.admin__field} style={{ border: 0, padding: 0, margin: '0.75rem 0 0' }}>
          <span>Set pieces</span>
          {Object.entries(PIECES).map(([id, piece]) => (
            <label key={id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline' }}>
              <input
                type="checkbox"
                checked={config.pieces.includes(id)}
                onChange={(event) => setConfig('pieces', event.target.checked ? [...config.pieces, id] : config.pieces.filter((item) => item !== id))}
              />
              <span>
                <strong>{piece.label}</strong> <span className={styles.admin__muted}>{piece.blurb}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className={styles.admin__actions} style={{ justifyContent: 'flex-start' }}>
          <button type="submit" className={styles.admin__primary} disabled={Boolean(busy)}>
            {busy === 'save' ? <Spinner size={14} label="Saving" /> : form.id ? 'Save changes' : 'Schedule'}
          </button>
          {form.id && (
            <button type="button" className={styles.admin__secondary} onClick={() => setForm(fromPreset('christmas'))} disabled={Boolean(busy)}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : !data.length ? (
        <p className={styles.admin__lead}>No themes yet. The island shows its own summer look.</p>
      ) : (
        <div className={styles['admin__table-wrap']}>
          <table className={styles.admin__table}>
            <thead>
              <tr>
                <th>Theme</th>
                <th>Window</th>
                <th>Look</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((theme) => (
                <tr key={theme.id}>
                  <td>
                    <strong>{theme.name}</strong>
                    <span className={styles.admin__chip}>{STATE[theme.state]}</span>
                  </td>
                  <td className={styles.admin__muted}>
                    {dateTime.format(theme.startsAt)} → {dateTime.format(theme.endsAt)}
                  </td>
                  <td className={styles.admin__muted}>{summary(theme.config)}</td>
                  <td className={styles.admin__actions}>
                    <a className={styles.admin__secondary} href={`/islands?theme=${theme.id}`} target="_blank" rel="noreferrer">
                      Preview ↗
                    </a>
                    <button type="button" className={styles.admin__secondary} onClick={() => edit(theme)} disabled={Boolean(busy)}>
                      Edit
                    </button>
                    {deleting === theme.id ? (
                      <button
                        type="button"
                        className={styles.admin__primary}
                        disabled={Boolean(busy)}
                        onClick={async () => {
                          await post(`delete${theme.id}`, { action: 'delete', id: theme.id }, `${theme.name} deleted`)
                          setDeleting(null)
                        }}
                      >
                        {busy === `delete${theme.id}` ? <Spinner size={14} label="Deleting" /> : 'Yes, delete'}
                      </button>
                    ) : (
                      <button type="button" className={styles.admin__secondary} onClick={() => setDeleting(theme.id)} disabled={Boolean(busy)}>
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
