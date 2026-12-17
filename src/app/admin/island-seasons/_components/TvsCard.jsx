'use client'

/**
 * @file app/admin/island-seasons/_components/TvsCard.jsx
 * @description Island TVs for the admin (lib/islandTv.js): every island with a TV, what's on it
 * now and its playlist, with visitors' open reports first. Switch off stops anyone but its owner
 * watching (the owner keeps the playlist) and settles its reports; Dismiss settles one report
 * and leaves the TV on.
 */

import { useState } from 'react'
import useSWR from 'swr'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const TVS_KEY = '/api/v1/admin/island-tv'
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`

/** @param {{ adminPass: object }} props */
export default function TvsCard({ adminPass }) {
  const { data, error, mutate } = useSWR(TVS_KEY, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)

  const post = async (label, body, done) => {
    setBusy(label)
    try {
      const response = await fetch(TVS_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(done, 'success')
    } catch (failure) {
      toast(failure.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const tvs = data?.tvs ?? []
  const reported = tvs.reduce((total, tv) => total + tv.reports.length, 0)

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Island TVs</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <p className={styles.admin__lead}>
            Owners play YouTube videos on their island’s TV for everyone there. Visitors can report a video; switching a TV off stops anyone but its owner watching it.
          </p>
          <div className={styles.admin__stats}>
            <span className={styles.admin__stat}>{tvs.length} TVs</span>
            <span className={styles.admin__stat}>{tvs.filter((tv) => tv.off).length} switched off</span>
            <span className={styles.admin__stat}>{reported} open reports</span>
          </div>
          {tvs.length === 0 ? (
            <p className={styles.admin__muted}>No island has a TV yet.</p>
          ) : (
            <div className={styles['admin__table-wrap']}>
              <table className={styles.admin__table}>
                <thead>
                  <tr>
                    <th>Island</th>
                    <th>Owner</th>
                    <th>On now</th>
                    <th>Reports</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {tvs.map((tv) => (
                    <tr key={tv.plot}>
                      <td>
                        #{tv.plot}
                        {tv.name && <span className={styles.admin__muted}> · {tv.name}</span>}
                        <div className={styles.admin__muted}>{tv.playlist.length} videos</div>
                      </td>
                      <td>{tv.owner ? <Profile creator={tv.owner} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" /> : '—'}</td>
                      <td>
                        {tv.off ? (
                          <span className={styles.admin__chip}>Switched off</span>
                        ) : tv.playing ? (
                          <a href={watchUrl(tv.playing.id)} target="_blank" rel="noopener noreferrer">
                            {tv.playing.title}
                          </a>
                        ) : (
                          <span className={styles.admin__muted}>Nothing on</span>
                        )}
                      </td>
                      <td>
                        {tv.reports.length === 0 ? (
                          <span className={styles.admin__muted}>None</span>
                        ) : (
                          tv.reports.map((report) => (
                            <div key={report.id}>
                              <a href={watchUrl(report.video)} target="_blank" rel="noopener noreferrer">
                                {report.title || report.video}
                              </a>
                              <span className={styles.admin__muted}> · {dateTime.format(report.at * 1000)} </span>
                              <button type="button" className={styles.admin__secondary} onClick={() => post(`dismiss${report.id}`, { action: 'dismiss', id: report.id }, 'Report dismissed')} disabled={Boolean(busy)}>
                                {busy === `dismiss${report.id}` ? <Spinner size={12} label="Dismissing" /> : 'Dismiss'}
                              </button>
                            </div>
                          ))
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={tv.off ? styles.admin__secondary : styles.admin__primary}
                          onClick={() => post(`off${tv.plot}`, { action: 'off', plot: tv.plot, off: !tv.off }, tv.off ? 'TV back on' : 'TV switched off')}
                          disabled={Boolean(busy)}
                        >
                          {busy === `off${tv.plot}` ? <Spinner size={12} label="Saving" /> : tv.off ? 'Switch on' : 'Switch off'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
