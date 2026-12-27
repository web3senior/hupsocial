'use client'

import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import EmptyState from '@/components/ui/EmptyState'
import useStoredChoice from '@/hooks/useStoredChoice'
import { getChainIconUrl, resolveChain } from '@/lib/chains'
import { measureBy, rankFormats } from '@/lib/insights/insightsMath'
import { POST_FORMAT_LABELS } from '@/lib/insights/postFormats'
import { useSidebarStore } from '@/stores/useSidebarStore'
import AudienceHours from './AudienceHours'
import { formatAverage, formatNumber, formatShort } from './format'
import { FORMAT_ICONS } from './formatIcons'
import MetricChart from './MetricChart'
import MetricTiles from './MetricTiles'
import { METRICS, METRIC_KEYS, listMetricOf } from './metrics'
import RankedBars from './RankedBars'
import TopPeople from './TopPeople'
import TopPosts from './TopPosts'
import styles from './InsightsReport.module.scss'

const MOST_FORMATS = 6

const postsNote = (count) => (count === 1 ? '1 post' : `${formatNumber(count)} posts`)

/** Each kind of post by what one of them usually gets, or nothing when there is nothing to compare. */
function readFormatRows(formats, metric) {
  // One post has no "usually": a single lucky poll would top the list
  const ranked = rankFormats(formats.filter(({ posts }) => posts > 1), metric.key).slice(0, MOST_FORMATS)
  if (ranked.length < 2 || ranked[0].average === 0) return []
  return ranked.map(({ format, posts, average }) => {
    const Icon = FORMAT_ICONS[format]
    return { key: format, label: POST_FORMAT_LABELS[format], note: postsNote(posts), icon: <Icon size={16} />, value: average, text: formatAverage(average) }
  })
}

/** Where the picked number came from, once that is more than one place. */
function readNetworkRows(networks, metric) {
  const rows = networks
    .map((entry) => ({ entry, value: measureBy(entry, metric.key) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value)
  if (rows.length < 2) return []
  return rows.map(({ entry, value }) => {
    const icon = getChainIconUrl(entry.network_id)
    return {
      key: entry.network_id,
      label: resolveChain(entry.network_id)?.name ?? `Network ${entry.network_id}`,
      note: entry.posts > 0 ? postsNote(entry.posts) : undefined,
      // eslint-disable-next-line @next/next/no-img-element
      icon: icon && <img src={icon} alt="" width={16} height={16} />,
      value,
      text: formatShort(value),
    }
  })
}

/**
 * One account's insights, once they are in. The tiles pick a number, and everything under them
 * is about it: how it went, which posts got it, what kind of post gets it, and on which network.
 * When readers are around, and who they are, does not depend on the pick.
 * @param {Object} props
 * @param {Object} props.data The API's answer.
 * @param {string} props.period How long the period turned out to be, as "30 days".
 * @param {boolean} props.isStale The next period is loading, and this is still the last one.
 */
export default function InsightsReport({ data, period, isStale }) {
  const [selected, setSelected] = useStoredChoice('insights-metric', METRIC_KEYS)
  const openComposer = useSidebarStore((state) => state.setIsComponentOpen)

  const metric = METRICS.find(({ key }) => key === selected)
  const listMetric = listMetricOf(metric)
  const formatRows = readFormatRows(data.formats, listMetric)
  const networkRows = readNetworkRows(data.networks, listMetric)
  const hasReactions = data.posts.length > 0

  return (
    <Rise as="div" targets="children" className={clsx(styles.report, isStale && styles['report--stale'])} aria-busy={isStale}>
      <MetricTiles metrics={data.metrics} period={period} selected={selected} onSelect={setSelected} />
      <MetricChart metric={metric} data={data.metrics[selected]} buckets={data.buckets} step={data.step} period={period} />

      {data.published === 0 && (
        <EmptyState
          align="center"
          size="lg"
          action={
            <button type="button" className={styles.report__write} onClick={() => openComposer(true)}>
              Write a post
            </button>
          }
        >
          You have not posted in the last {period}.
        </EmptyState>
      )}

      {hasReactions && <TopPosts posts={data.posts} metric={listMetric} />}

      {formatRows.length > 0 && (
        <RankedBars
          title="What works best"
          hint="Only counts posts from this period. An older post has had more time to collect its numbers, so it would not be a fair comparison."
          intro={`Average ${listMetric.many} for each kind of post you made.`}
          color={listMetric.color}
          rows={formatRows}
        />
      )}

      <AudienceHours hours={data.hours} timeZone={data.time_zone} />
      <TopPeople people={data.people} />

      {networkRows.length > 0 && <RankedBars title="By network" intro={`Where your ${listMetric.many} came from.`} color={listMetric.color} rows={networkRows} />}
    </Rise>
  )
}
