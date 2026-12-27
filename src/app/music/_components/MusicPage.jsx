import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { MUSIC_PATH } from '@/config/music'
import pool from '@/lib/db'
import { readMusicOffer } from '@/lib/music/server'
import styles from '../page.module.scss'
import MusicDoor from './MusicDoor'
import MusicTabs from './MusicTabs'

/**
 * What every music page stands in: its name in the header, the tabs, and the card under them.
 * @param {Object} props
 * @param {string} [props.name]
 * @param {boolean} [props.inside] One step below the tabs: a way back instead of them.
 * @param {React.ReactNode} [props.tools] What stands beside the tabs.
 * @param {React.ReactNode} props.children
 */
export default async function MusicPage({ name = 'Music', inside = false, tools, children }) {
  const offer = await readMusicOffer(pool).catch((error) => {
    console.error('[music] offer:', error.message)
    return null
  })
  return (
    <MusicDoor offer={offer}>
      <PageTitle name={name} changeDocumentTitle={false} backHref={inside ? MUSIC_PATH : ''} backLabel="All music" containerWidth="large" />
      {!inside && <MusicTabs>{tools}</MusicTabs>}
      <div className={clsx(styles.page, 'animate', 'fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          {children}
        </div>
      </div>
    </MusicDoor>
  )
}
