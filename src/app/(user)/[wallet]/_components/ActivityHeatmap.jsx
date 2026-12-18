'use client'

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { config } from '@/config/wagmi'
import styles from './ActivityHeatmap.module.scss'

const DAY_MS = 24 * 3600 * 1000
const LEVELS = [0, 1, 2, 3, 4]

const numberFormat = new Intl.NumberFormat()
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
const listFormat = new Intl.ListFormat(undefined, { style: 'short', type: 'conjunction' })

/** What each kind of action is called, by count. */
const KINDS = [
  ['posts', 'post', 'posts'],
  ['comments', 'comment', 'comments'],
  ['reposts', 'repost', 'reposts'],
  ['likes', 'like', 'likes'],
]

const dayTotal = (day) => day.posts + day.comments + day.reposts + day.likes

/** "4 posts, 2 comments & 7 likes", leaving out kinds with none. */
function describeCounts(counts) {
  const parts = KINDS.filter(([key]) => counts[key] > 0).map(
    ([key, one, many]) => `${numberFormat.format(counts[key])} ${counts[key] === 1 ? one : many}`
  )
  return listFormat.format(parts)
}

/**
 * A network as the grid shows it: its name and its brand colour (config/wagmi.js primaryColor).
 * A network the app has no config for still gets a name, and the app accent as its colour.
 */
function readNetwork(id) {
  const chain = config.chains.find((item) => item.id === Number(id))
  return { id: Number(id), name: chain?.name ?? `Network ${id}`, color: chain?.primaryColor ?? null }
}

/** A day's networks, busiest first, as `[{ id, name, color, count }]`. */
const rankNetworks = (networks = {}) =>
  Object.entries(networks)
    .map(([id, count]) => ({ ...readNetwork(id), count }))
    .sort((a, b) => b.count - a.count)

/** A UTC 'YYYY-MM-DD' string as a Date at that day's midnight UTC. */
const parseDay = (value) => new Date(`${value}T00:00:00Z`)

/**
 * The window from the server, or, until it answers, the same 53 weeks worked out here, so the
 * empty grid already has its final size and nothing moves when the data lands.
 */
function readWindow(data) {
  if (data) return { from: parseDay(data.from), to: parseDay(data.to) }
  const now = new Date()
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const from = new Date(to.getTime() - (to.getUTCDay() + 52 * 7) * DAY_MS)
  return { from, to }
}

/**
 * The shade thresholds: the quartiles of this wallet's own active days, so a quiet account's
 * busiest day still reads dark and a busy one's ordinary day does not.
 */
function readThresholds(totals) {
  const sorted = totals.filter((value) => value > 0).sort((a, b) => a - b)
  if (sorted.length === 0) return [0, 0, 0]
  const at = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))]
  return [at(0.25), at(0.5), at(0.75)]
}

const levelOf = (total, [q1, q2, q3]) => (total === 0 ? 0 : total <= q1 ? 1 : total <= q2 ? 2 : total <= q3 ? 3 : 4)

async function fetchActivity(address) {
  const response = await fetch(`/api/v1/users/${encodeURIComponent(address)}/activity`)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.success) throw new Error(body?.error || 'Could not load activity')
  return body.data
}

/**
 * A year of a wallet's onchain social activity, one square per UTC day: posts, comments,
 * reposts and likes given. Columns are weeks, Sunday on top; the newest week sits at the right.
 * Each day wears the colour of the network it was busiest on, so LUKSO days read pink and Base
 * days blue.
 * @param {{ address: string }} props
 */
export default function ActivityHeatmap({ address }) {
  const scrollRef = useRef(null)
  const { data, isError } = useQuery({
    queryKey: ['profile-activity', address?.toLowerCase()],
    queryFn: () => fetchActivity(address),
    enabled: Boolean(address),
    staleTime: 5 * 60_000,
  })

  const { weeks, months, total, label, networks } = useMemo(() => {
    const { from, to } = readWindow(data)
    const byDate = new Map((data?.days ?? []).map((day) => [day.date, day]))
    const thresholds = readThresholds([...byDate.values()].map(dayTotal))

    // The year's networks, busiest first, for the legend and the grid's default colour
    const yearNetworks = {}
    for (const day of byDate.values()) {
      for (const [id, count] of Object.entries(day.networks ?? {})) yearNetworks[id] = (yearNetworks[id] ?? 0) + count
    }

    const cells = []
    for (let time = from.getTime(); time <= to.getTime(); time += DAY_MS) {
      const date = new Date(time)
      const key = date.toISOString().slice(0, 10)
      const day = byDate.get(key)
      const sum = day ? dayTotal(day) : 0
      const dayNetworks = day ? rankNetworks(day.networks) : []
      const where = dayNetworks.length ? ` on ${listFormat.format(dayNetworks.map((network) => network.name))}` : ''
      cells.push({
        key,
        level: levelOf(sum, thresholds),
        color: dayNetworks[0]?.color ?? null,
        title: sum > 0 ? `${describeCounts(day)}${where} · ${dayFormat.format(date)}` : `No activity · ${dayFormat.format(date)}`,
      })
    }

    const weekList = []
    for (let index = 0; index < cells.length; index += 7) weekList.push(cells.slice(index, index + 7))

    // A month is named over the first week that holds its 1st. Labels near either edge would be
    // cut off by the scroller, so the opening week is named only with room before the next label,
    // and none is placed in the last column.
    const monthLabels = []
    weekList.forEach((_, column) => {
      const sunday = new Date(from.getTime() + column * 7 * DAY_MS)
      if (column === 0 || sunday.getUTCDate() <= 7) monthLabels.push({ column, text: monthFormat.format(sunday) })
    })
    if (monthLabels.length > 1 && monthLabels[1].column < 3) monthLabels.shift()
    while (monthLabels.length && monthLabels.at(-1).column > weekList.length - 2) monthLabels.pop()

    const totals = data?.totals ?? { posts: 0, comments: 0, reposts: 0, likes: 0 }
    const count = dayTotal(totals)
    return {
      weeks: weekList,
      months: monthLabels,
      total: count,
      label: count > 0 ? `${describeCounts(totals)} in the last year` : 'No onchain activity in the last year',
      networks: rankNetworks(yearNetworks),
    }
  }, [data])

  // The card shows only part of the year: open on the newest weeks, the way the grid is read
  useLayoutEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [weeks.length, data])

  // A mouse drags the year sideways the way a finger swipes it; touch and pen keep native scrolling
  const dragRef = useRef(null)
  const onPointerDown = (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    dragRef.current = { x: event.clientX, left: event.currentTarget.scrollLeft }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.classList.add(styles['heatmap__scroll--dragging'])
  }
  const onPointerMove = (event) => {
    if (!dragRef.current) return
    event.currentTarget.scrollLeft = dragRef.current.left - (event.clientX - dragRef.current.x)
  }
  const endDrag = (event) => {
    if (!dragRef.current) return
    dragRef.current = null
    event.currentTarget.classList.remove(styles['heatmap__scroll--dragging'])
  }

  if (isError) return null

  const streak = data?.streak?.current ?? 0
  // 1 January 2023 was a Sunday, so these are Monday, Wednesday and Friday in the viewer's language
  const weekdays = [1, 3, 5].map((index) => ({ index, text: weekdayFormat.format(new Date(Date.UTC(2023, 0, 1 + index))) }))
  const mainColor = networks[0]?.color

  return (
    <section
      className={styles.heatmap}
      aria-labelledby={`activity-${address}`}
      aria-busy={!data}
      style={mainColor ? { '--cell-color': mainColor } : undefined}
    >
      <header className={styles.heatmap__header}>
        <h2 id={`activity-${address}`} className={styles.heatmap__title}>
          Onchain activity
        </h2>
        <p className={styles.heatmap__summary}>
          {data ? (
            <>
              {numberFormat.format(total)} {total === 1 ? 'action' : 'actions'} in the last year
              {streak > 1 && <span className={styles.heatmap__streak}> · {numberFormat.format(streak)}-day streak</span>}
            </>
          ) : (
            ' '
          )}
        </p>
      </header>

      <div className={styles.heatmap__body}>
        <ul className={styles.heatmap__weekdays} aria-hidden="true">
          {weekdays.map((day) => (
            <li key={day.index} className={styles.heatmap__weekday} style={{ gridRow: day.index + 1 }}>
              {day.text}
            </li>
          ))}
        </ul>

        <div
          ref={scrollRef}
          className={styles.heatmap__scroll}
          style={{ '--weeks': weeks.length }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <ul className={styles.heatmap__months} aria-hidden="true">
            {months.map((month) => (
              <li key={month.column} className={styles.heatmap__month} style={{ gridColumn: month.column + 1 }}>
                {month.text}
              </li>
            ))}
          </ul>

          <div className={styles.heatmap__grid} role="img" aria-label={data ? label : 'Loading activity'}>
            {weeks.flat().map((cell) => (
              <span
                key={cell.key}
                className={clsx(styles.heatmap__cell, styles[`heatmap__cell--level${cell.level}`])}
                style={cell.color ? { '--cell-color': cell.color } : undefined}
                title={cell.title}
              />
            ))}
          </div>
        </div>
      </div>

      <footer className={styles.heatmap__footer}>
        <ul className={styles.heatmap__networks}>
          {networks.map((network) => (
            <li key={network.id} className={styles.heatmap__network} style={network.color ? { '--cell-color': network.color } : undefined}>
              {network.name}
            </li>
          ))}
        </ul>

        <div className={styles.heatmap__legend} aria-hidden="true">
          <span>Less</span>
          {LEVELS.map((level) => (
            <span key={level} className={clsx(styles.heatmap__cell, styles[`heatmap__cell--level${level}`])} />
          ))}
          <span>More</span>
        </div>
      </footer>
    </section>
  )
}
