'use client'

import { useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, PlusIcon, SquaresFourIcon, XIcon } from '@phosphor-icons/react'
import DropsHero from '@/components/DropsHero'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Select from '@/components/ui/Select'
import Shimmer from '@/components/ui/Shimmer'
import { APP_SPOTS, useAppsDirectory, useAppsRefresh, useAppsWallet, useMyApps } from '@/hooks/useApps'
import useRailScroll from '@/hooks/useRailScroll'
import { SPOT_PRICE, useSpotOffer, useUnfinishedSpots } from '@/hooks/useSpots'
import { appHost } from '@/lib/apps'
import { openConnect } from '@/lib/connectDialog'
import AppCard from './AppCard'
import AppFormDialog from './AppFormDialog'
import BuildGuide from './BuildGuide'
import MyApps from './MyApps'
import { networkOption } from '@/components/ui/networkOption'
import ReviewQueue from './ReviewQueue'
import styles from './AppsDirectory.module.scss'

const countFormat = new Intl.NumberFormat()
const countOf = (count, one, many) => `${countFormat.format(count)} ${count === 1 ? one : many}`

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
  const [view, setView] = useState('explore')
  const formRef = useRef(null)
  const guideRef = useRef(null)

  // A featured spot that was paid for and left before Hup had seen it
  useUnfinishedSpots(APP_SPOTS, useAppsRefresh())

  const running = useMemo(() => apps.filter((app) => app.embeddable).length, [apps])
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
      <DropsHero
        title="Apps that run right here, with the wallet you already use."
        action={
          <>
            <button type="button" data-quiet onClick={() => guideRef.current?.open()}>
              How to build one
            </button>
            <button type="button" onClick={() => openForm()}>
              <PlusIcon size={16} weight="bold" aria-hidden="true" />
              List your app
            </button>
          </>
        }
      >
        {apps.length > 0 ? `${countOf(apps.length, 'app', 'apps')}, ${countFormat.format(running)} running inside Hup` : 'Games, trading and tools'}
      </DropsHero>

      <SegmentedControl as="tabs" label="Apps" options={views} value={shown} onChange={setView} className={styles.apps__views} />

      <div id="apps-panel" role="tabpanel" aria-labelledby={`apps-tab-${shown}`} className={styles.apps__panel}>
        {shown === 'explore' && <Explore apps={apps} categories={categories} networks={networks} error={error} isLoading={isLoading} showMine={() => setView('mine')} />}
        {shown === 'mine' && <MyApps wallet={wallet} apps={myApps} isLoading={isLoadingMine} openForm={openForm} />}
        {shown === 'review' && <ReviewQueue waiting={waiting} hidden={hidden} />}
      </div>

      <BuildGuide ref={guideRef} />
      <AppFormDialog ref={formRef} onSaved={() => setView('mine')} />
    </div>
  )
}

function Explore({ apps, categories, networks, error, isLoading, showMine }) {
  const { isOpen: canBuySpot } = useSpotOffer(APP_SPOTS)
  const [query, setQuery] = useState('')
  const [network, setNetwork] = useState('all')
  const [category, setCategory] = useState('all')
  const searchRef = useRef(null)

  // Only what an app is filed under: an empty topic is a dead end
  const usedNetworks = networks.filter(({ id }) => apps.some((app) => app.network.id === id))
  const usedCategories = categories.filter(({ id }) => apps.some((app) => app.category.id === id))

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = apps.filter((app) => {
    if (network !== 'all' && app.network.id !== Number(network)) return false
    if (category !== 'all' && app.category.id !== category) return false
    const text = [app.name, app.description, app.category.name, app.network.name, appHost(app.url), app.ownerRow?.display_name, app.ownerRow?.username, ...app.tags].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })

  const filters = [words.length > 0, network !== 'all', category !== 'all'].filter(Boolean).length
  const clearAll = () => {
    setQuery('')
    setNetwork('all')
    setCategory('all')
  }

  // The top row only while nothing is narrowed: a search is answered by one list, not two
  const featured = filters ? [] : found.filter((app) => app.featured)
  const rest = found.filter((app) => !featured.includes(app))

  return (
    <>
      <search className={styles.toolbar}>
        <div className={styles.toolbar__row}>
          <label className={clsx(styles.search, query && styles['search--filled'])}>
            <MagnifyingGlassIcon size={18} aria-hidden="true" className={styles.search__icon} />
            <input
              ref={searchRef}
              type="search"
              name="q"
              className={styles.search__input}
              placeholder="Search apps"
              aria-label="Search apps"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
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
                  setQuery('')
                  searchRef.current?.focus()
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
              onChange={(event) => setNetwork(event.target.value)}
            />
          )}
        </div>

        {usedCategories.length > 1 && <CategoryRail categories={usedCategories} value={category} onChange={setCategory} />}
      </search>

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
            {filters ? countOf(found.length, 'app found', 'apps found') : featured.length ? 'More apps' : 'All apps'}
          </h2>
          {filters > 0 && (
            <button type="button" className={styles.section__link} onClick={clearAll}>
              Clear {filters === 1 ? 'filter' : 'filters'}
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
                {filters ? <MagnifyingGlassIcon size={26} /> : <SquaresFourIcon size={26} />}
              </span>
              <strong>{error ? 'Apps didn’t load' : filters ? 'No app matches' : 'No apps yet'}</strong>
              <p>{error ? 'Check your connection and reload the page.' : filters ? 'Try a shorter search, or another topic.' : 'Yours can be the first one here.'}</p>
            </div>
          )
        )}
      </section>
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
