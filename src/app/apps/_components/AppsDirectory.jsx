'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { rise } from 'cube-motion'
import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, PlayIcon, PlusIcon, SquaresFourIcon, XIcon } from '@phosphor-icons/react'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Select from '@/components/ui/Select'
import Shimmer from '@/components/ui/Shimmer'
import { APP_SPOTS, useAppsDirectory, useAppsRefresh, useAppsWallet, useMyApps } from '@/hooks/useApps'
import useRailScroll from '@/hooks/useRailScroll'
import { SPOT_PRICE, useSpotOffer, useUnfinishedSpots } from '@/hooks/useSpots'
import { openConnect } from '@/lib/connectDialog'
import AppButton from './AppButton'
import AppCard from './AppCard'
import AppFormDialog from './AppFormDialog'
import BuildGuide from './BuildGuide'
import MyApps from './MyApps'
import { networkOption } from '@/components/ui/networkOption'
import ReviewQueue from './ReviewQueue'
import useAppFilters from './useAppFilters'
import styles from './AppsDirectory.module.scss'

const countFormat = new Intl.NumberFormat()
const countOf = (count, one, many) => `${countFormat.format(count)} ${count === 1 ? one : many}`

// Quick enough that the last card of a full page is still in on time
const CARD_STAGGER_MS = 30

/**
 * Apps Directory
 * Three views on one page: everything that is listed, what the connected wallet has listed, and,
 * for a reviewer, what is waiting for them. The first two are always there, so nothing on the
 * page moves when a wallet finishes connecting.
 * @param {object} [props.initial] The directory as the server read it for this page.
 */
export default function AppsDirectory({ initial }) {
  const wallet = useAppsWallet()
  const { apps, categories, networks, error, isLoading } = useAppsDirectory(initial)
  const { apps: myApps, canReview, waiting, hidden, isLoading: isLoadingMine } = useMyApps(wallet)
  const filters = useAppFilters(apps)
  const [view, setView] = useState('explore')
  const formRef = useRef(null)
  const guideRef = useRef(null)

  // A featured spot that was paid for and left before Hup had seen it
  useUnfinishedSpots(APP_SPOTS, useAppsRefresh())

  const openForm = (app) => (wallet ? formRef.current?.open(app) : openConnect())

  const views = [
    { value: 'explore', label: 'Explore', id: 'apps-tab-explore', panelId: 'apps-panel' },
    { value: 'mine', label: myApps.length ? `Your apps · ${countFormat.format(myApps.length)}` : 'Your apps', id: 'apps-tab-mine', panelId: 'apps-panel' },
    ...(canReview ? [{ value: 'review', label: waiting.length ? `Review · ${countFormat.format(waiting.length)}` : 'Review', id: 'apps-tab-review', panelId: 'apps-panel' }] : []),
  ]
  // A reviewer who switches to another wallet is left without the tab they were on
  const shown = views.some(({ value }) => value === view) ? view : 'explore'

  return (
    <div className={styles.apps}>
      <div className={styles.apps__bar}>
        <SegmentedControl as="tabs" label="Apps" options={views} value={shown} onChange={setView} className={styles.apps__views} />
        {shown === 'explore' && <AppSearch apps={apps} networks={networks} filters={filters} />}
        <AppButton tone="primary" icon={PlusIcon} className={styles.apps__list} onClick={() => openForm()}>
          List your app
        </AppButton>
      </div>

      <div id="apps-panel" role="tabpanel" aria-labelledby={`apps-tab-${shown}`} className={styles.apps__panel}>
        {shown === 'explore' && (
          <Explore
            apps={apps}
            categories={categories}
            filters={filters}
            error={error}
            isLoading={isLoading}
            showMine={() => setView('mine')}
            showGuide={() => guideRef.current?.open()}
          />
        )}
        {shown === 'mine' && <MyApps wallet={wallet} apps={myApps} isLoading={isLoadingMine} openForm={openForm} />}
        {shown === 'review' && <ReviewQueue waiting={waiting} hidden={hidden} />}
      </div>

      <BuildGuide ref={guideRef} />
      <AppFormDialog ref={formRef} onSaved={() => setView('mine')} />
    </div>
  )
}

function AppSearch({ apps, networks, filters: { query, network, narrow } }) {
  const inputRef = useRef(null)
  // Only networks an app is on: an empty one is a dead end
  const usedNetworks = networks.filter(({ id }) => apps.some((app) => app.network.id === id))

  return (
    <search className={styles.toolbar}>
      <label className={clsx(styles.search, query && styles['search--filled'])}>
        <MagnifyingGlassIcon size={18} aria-hidden="true" className={styles.search__icon} />
        <input
          ref={inputRef}
          type="search"
          name="q"
          className={styles.search__input}
          placeholder="Search apps"
          aria-label="Search apps"
          value={query}
          onChange={(event) => narrow({ query: event.target.value })}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            className={styles.search__clear}
            aria-label="Clear search"
            onClick={() => {
              narrow({ query: '' })
              inputRef.current?.focus()
            }}
          >
            <XIcon size={14} weight="bold" aria-hidden="true" />
          </button>
        )}
      </label>

      {usedNetworks.length > 1 && (
        <Select
          className={styles.toolbar__select}
          name="network"
          aria-label="Network"
          value={network}
          options={[{ value: 'all', label: 'All networks' }, ...usedNetworks.map(networkOption)]}
          onChange={(event) => narrow({ network: event.target.value })}
        />
      )}
    </search>
  )
}

function Explore({ apps, categories, filters, error, isLoading, showMine, showGuide }) {
  const { isOpen: canBuySpot } = useSpotOffer(APP_SPOTS)
  const { network, category, runsInHup, found, active, narrow, clear } = filters
  const resultsRef = useRef(null)

  // Only what an app is filed under: an empty topic is a dead end
  const usedCategories = categories.filter(({ id }) => apps.some((app) => app.category.id === id))
  const running = apps.filter((app) => app.embeddable).length
  // A choice only while some do and some don't
  const canPickRunning = running > 0 && running < apps.length

  // The cards come in again when a filter changes, which shows that the list did even where its
  // first cards stayed the same. Not on arrival, when they are already there, nor while typing.
  const narrowedTo = [network, category, runsInHup].join()
  const risenFor = useRef(narrowedTo)
  useEffect(() => {
    if (risenFor.current === narrowedTo) return
    risenFor.current = narrowedTo
    rise(resultsRef.current.querySelectorAll('li'), { stagger: CARD_STAGGER_MS })
  }, [narrowedTo])

  // The top row only while nothing is narrowed: a search is answered by one list, not two
  const featured = active ? [] : found.filter((app) => app.featured)
  const rest = found.filter((app) => !featured.includes(app))

  return (
    <>
      {(canPickRunning || usedCategories.length > 1) && (
        <div className={styles.filters}>
          {canPickRunning && (
            <button type="button" className={clsx(styles.filters__runs, runsInHup && styles['filters__runs--active'])} aria-pressed={runsInHup} onClick={() => narrow({ runsInHup: !runsInHup })}>
              <PlayIcon size={11} weight="fill" aria-hidden="true" />
              Runs in Hup · {countFormat.format(running)}
            </button>
          )}
          {usedCategories.length > 1 && <CategoryRail categories={usedCategories} value={category} onChange={(next) => narrow({ category: next })} />}
        </div>
      )}

      <div ref={resultsRef} className={styles.results}>
        {featured.length > 0 && (
          <section className={styles.section} aria-labelledby="apps-featured">
            <div className={styles.section__head}>
              <h2 id="apps-featured">Featured</h2>
              {canBuySpot && (
                <button type="button" className={styles.section__link} onClick={showMine}>
                  Feature yours for {SPOT_PRICE}
                </button>
              )}
            </div>
            <ul className={clsx(styles.grid, styles['grid--featured'])}>
              {featured.map((app) => (
                <li key={app.id}>
                  <AppCard app={app} featured />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={styles.section} aria-labelledby="apps-all">
          <div className={styles.section__head}>
            <h2 id="apps-all" role="status">
              {active ? countOf(found.length, 'app found', 'apps found') : featured.length ? 'More apps' : 'All apps'}
            </h2>
            {active > 0 ? (
              <button type="button" className={styles.section__link} onClick={clear}>
                Clear {active === 1 ? 'filter' : 'filters'}
              </button>
            ) : (
              <button type="button" className={styles.section__link} onClick={showGuide}>
                How to build one
              </button>
            )}
          </div>

          {isLoading ? (
            <ul className={styles.grid}>
              {Array.from({ length: 6 }, (_, index) => (
                <Shimmer key={index} as="li" className={styles.grid__blank} />
              ))}
            </ul>
          ) : rest.length > 0 ? (
            <ul className={styles.grid}>
              {rest.map((app) => (
                <li key={app.id}>
                  <AppCard app={app} />
                </li>
              ))}
            </ul>
          ) : (
            featured.length === 0 && (
              <div className={styles.empty}>
                <span className={styles.empty__icon} aria-hidden="true">
                  {active ? <MagnifyingGlassIcon size={26} /> : <SquaresFourIcon size={26} />}
                </span>
                <strong>{error ? 'Apps didn’t load' : active ? 'No app matches' : 'No apps yet'}</strong>
                <p>{error ? 'Check your connection and reload the page.' : active ? 'Try a shorter search, or another topic.' : 'Yours can be the first one here.'}</p>
              </div>
            )
          )}
        </section>
      </div>
    </>
  )
}

/** Topics on one row that scrolls sideways, with arrows once it is longer than the page. */
function CategoryRail({ categories, value, onChange }) {
  const railRef = useRef(null)
  const { canScrollLeft, canScrollRight, scrollByPage } = useRailScroll(railRef, [categories.length])

  return (
    <div className={styles.rail}>
      <div
        ref={railRef}
        className={clsx(styles.rail__track, canScrollLeft && styles['rail__track--moreLeft'], canScrollRight && styles['rail__track--moreRight'])}
        role="group"
        aria-label="Topic"
      >
        {[{ id: 'all', name: 'All topics' }, ...categories].map(({ id, name }) => (
          <button key={id} type="button" className={clsx(styles.rail__chip, value === id && styles['rail__chip--active'])} aria-pressed={value === id} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>

      {(canScrollLeft || canScrollRight) && (
        <div className={styles.rail__arrows}>
          <button type="button" aria-label="Scroll topics left" disabled={!canScrollLeft} onClick={() => scrollByPage(-1)}>
            <CaretLeftIcon size={14} weight="bold" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Scroll topics right" disabled={!canScrollRight} onClick={() => scrollByPage(1)}>
            <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}
